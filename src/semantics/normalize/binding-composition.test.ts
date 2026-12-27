import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { compile } from '../../compiler.js'
import { actualHostAliasTemplateOf, authenticatedCapturedBulkAssignmentCall } from '../../ir/intrinsic-call-facts.js'
import { allOperationsOf } from '../../ir/model.js'
import { resultOfIrOperation } from '../../ir/queries.js'
import { nodeOfOperation, operationOfResult } from '../../identity/ids.js'
import { coreHostMembers } from '../../targets/cpp/host/host-members.js'
import { noPluginCapabilities, type CompilerPlugin } from '../../plugins/model.js'
import { attachSourceNativeGlobals } from '../host-declaration-provenance.js'
import { indexValueFlow } from './flow/value-flow.js'
import { wholeProgram } from './reachability.js'
import { settleBindingCensus } from './binding-fixpoint.js'
import { censusParameterBindings, emptyParameterBindingCensus } from './parameter-bindings.js'
import {
  attachDeferredIntrinsicProtocolLedger,
  createDeferredIntrinsicProtocolLedger,
  failedIntrinsicProtocolRequirements
} from './deferred-intrinsic-protocols.js'
import { createIdentityTable } from './identities.js'
import { HostMutationTaint, everyKey } from './host-mutation-keys.js'
import { censusLocalBindings } from './local-bindings.js'
import { composeReturnBindings } from './return-bindings.js'

test('a contextually typed array parameter carries missing positions into a defaulted call', () => {
  const entry = resolve('test/fixtures/destructured-reduce-default.ts')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `export {}
         function append(chunk: string, from: string, replacement = from + '!'): string { return chunk + replacement }
         const rows: string[][] = [['a'], ['b', 'c']]
         console.log(rows.reduce((chunk, [from, to]) => append(chunk, from, to), ''))
         function tuple([, fixed]: [string, string]): string { return fixed }
         console.log(tuple(['a', 'b']))`
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  const operations = (result.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const readsOf = (name: string) =>
    operations.flatMap((operation) =>
      operation.kind === 'binding-read' &&
      operation.lineage &&
      result.textOfNode(nodeOfOperation(operationOfResult(operation.lineage))) === name
        ? [operation.result.representation.kind]
        : []
    )
  assert.deepEqual(readsOf('to'), ['optional'])
  assert.deepEqual(readsOf('replacement'), ['string'])
  assert.deepEqual(readsOf('fixed'), ['string'])
})

test('a guarded own computed snapshot keeps the stored absence separate from its selected return', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const build = (stated: boolean, mutate = '', additionalEntry = '') =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          ${stated ? "/** @param {'seed'|'pick'} kind @param {Record<string, string | undefined>} props */" : ''}
          function read(kind, props) {
            switch (kind) {
              case 'seed':
                var first = null;
                for (first in props) { if (first === 'x') break; }
                var scratch = (first = null);
                return null;
              case 'pick':
                first = null;
                ${mutate}
                for (var key in props)
                  if (props.hasOwnProperty(key) && ((scratch = props[key]), null != scratch))
                    switch (key) {
                      case 'value': first = scratch; break;
                    }
                return first;
            }
            return null;
          }
          read('seed', { x: 'one' });
          console.log(read('pick', { value: 'picked' }));
          console.log(read('pick', { value: undefined }));
          ${additionalEntry}
        `
        ]
      ])
    })
  for (const [stated, mutate] of [
    [false, ''],
    [true, ''],
    [false, "props.value = 'changed';"]
  ] as const) {
    const result = build(stated, mutate)
    assert.ok(result.source, JSON.stringify(result.diagnostics.diagnostics))
    const types = (text: string) => {
      const binding = [...result.graph.operations.values()].find(
        (operation) =>
          operation.family === 'binding' && operation.action === 'initialize' && result.textOfNode(nodeOfOperation(operation.id)) === text
      )
      const storage = binding && result.graph.structuralTypes.get(binding.results[0]!.type)?.shape
      assert.ok(storage?.kind === 'union', JSON.stringify(storage))
      return storage.members.map((arm) => result.graph.structuralTypes.get(arm)?.shape)
    }
    const snapshot = types('__gea_loop_scratch = props[key]')
    assert.ok(snapshot.some((arm) => arm?.kind === 'primitive' && arm.primitive === 'undefined'))
    const destination = types('__gea_loop_first = null')
    assert.ok(destination.some((arm) => arm?.kind === 'primitive' && arm.primitive === 'null'))
    assert.ok(destination.some((arm) => (arm?.kind === 'primitive' || arm?.kind === 'literal') && arm.primitive === 'string'))
    assert.ok(!destination.some((arm) => arm?.kind === 'primitive' && arm.primitive === 'undefined'))
  }
  const callback = build(false, '', "function relay(fn) { return fn('pick', { value: 'other' }); } relay(read);")
  assert.ok(callback.source, JSON.stringify(callback.diagnostics.diagnostics))
  assert.ok(
    callback.refusals.some(
      (refusal) => refusal.stage === 'census' && refusal.reason === 'write-unresolved' && refusal.owner.includes('__gea_loop_scratch')
    )
  )
})

test('a sealed nullish guard skips a named store of that same binding', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  for (const liveCall of [false, true]) {
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const owner = { callback: null };
        const trace = [];
        function effect() { trace.push(1); return owner; }
        function store(callback) {
          callback = void 0 === callback ? null : callback;
          null !== callback && (effect().callback = callback);
        }
        store(null);
        ${liveCall ? 'store(() => 7);' : ''}
        console.log(trace.length, typeof owner.callback);
      `
        ]
      ])
    })
    assert.ok(result.source, JSON.stringify(result.refusals))
    const owner = result.irBodies?.find((body) => body.functionName === 'store')
    assert.ok(owner)
    const operations = [...owner.blocks.values()].flatMap(allOperationsOf)
    assert.equal(
      operations.some((operation) => operation.kind === 'set'),
      liveCall
    )
    assert.equal(
      operations.some((operation) => operation.kind === 'call'),
      liveCall
    )
  }
})

test('a private own cursor snapshot keeps its Get while excluding a closed null guard arm', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const build = (selected: number, mutate = '') =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
      export {};
      let index = -1;
      const values = [];
      function push(cursor, value) { index++; values[index] = cursor.current; cursor.current = value; }
      function pop(cursor) { if (index >= 0) { cursor.current = values[index]; values[index] = null; index--; } }
      const data = {current: {tag: 13}}, counter = {current: 7};
      const reset = {current: null};
      function loadHandler() { push(reset, {tag: 13}); pop(reset); }
      function resetHandler() { pop(reset); }
      function check(tag) {
        switch (tag) {
          case 1: loadHandler(); break;
          case 2: resetHandler(); break;
          case 3: push(reset, {tag: 13}); break;
        }
        ${mutate}
        const handler = reset.current;
        null !== handler && handler.tag === 13 && console.log('TAG HIT');
      }
      push(data, {tag: 14});
      push(counter, 20);
      pop(counter);
      check(${selected});
      console.log(counter.current);
    `
        ]
      ])
    })
  for (const [selected, mutate, live] of [
    [0, '', false],
    [2, '', true],
    [0, 'reset.current = {tag: 13};', true]
  ] as const) {
    const compiled = build(selected, mutate)
    if (!live) assert.ok(compiled.source, JSON.stringify(compiled.refusals))
    const body = compiled.irBodies?.find((one) => one.functionName === 'check')
    assert.ok(body)
    const reads = [...body.blocks.values()]
      .flatMap(allOperationsOf)
      .flatMap((operation) =>
        operation.kind === 'get' && operation.lineage ? [compiled.textOfNode(nodeOfOperation(operationOfResult(operation.lineage)))] : []
      )
    assert.ok(reads.includes('reset.current'))
    assert.equal(reads.includes('handler.tag'), live)
    if (!live) assert.doesNotMatch(compiled.source!, /TAG HIT/)
  }
})

test('a proved native Array push packs its erased call frame without boxing the native element', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const build = (override: string, annotateField = true) =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
      export {};
      function Item(tag) { this.tag = tag; this.removed = null; }
      function make(tag) { return new Item(tag); }
      function remove(parent, child) {
        const removed = parent.removed;
        null === removed ? (parent.removed = ${annotateField ? '(/** @type {Item[]} */ ([child]))' : '[child]'}) : ${override}removed.push(child)${override ? ')' : ''};
      }
      const owner = make(0), first = make(1), second = make(2);
      remove(owner, first);
      remove(owner, second);
      console.log(owner.removed[0] === first, owner.removed[1] === second, owner.removed[2] === undefined);
    `
        ]
      ])
    })
  for (const annotateField of [true, false]) {
    const compiled = build('', annotateField)
    assert.ok(compiled.source, JSON.stringify(compiled.refusals))
    const body = compiled.irBodies?.find((one) => one.functionName === 'remove')
    assert.ok(body)
    const call = [...body.blocks.values()].flatMap(allOperationsOf).find((operation) => operation.kind === 'call')
    assert.ok(call?.kind === 'call')
    const pack = call.arguments[0]?.representation
    assert.ok(pack?.kind === 'array-object')
    if (annotateField) assert.equal(pack.element.kind, 'native-record-ref')
    else assert.ok(pack.element.kind === 'optional' && pack.element.payload.kind === 'native-record-ref')
  }
  for (const annotateField of [true, false]) {
    const changed = build('(removed.push = function (item) { console.log(item.tag); }, ', annotateField)
    const changedCall = [...changed.graph.operations.values()].find(
      (operation) => operation.family === 'invocation' && changed.textOfNode(nodeOfOperation(operation.id)) === 'removed.push(child)'
    )
    assert.ok(changedCall?.family === 'invocation')
    assert.equal(changedCall.stockArrayPush, undefined)
  }
})

test('a proved native array supplies the nominal ABI of a direct stored formal through validation', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const build = (extra: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
      export {};
      function Item(tag) { this.tag = tag; this.removed = null; }
      function make(tag) { return new Item(tag); }
      function remove(parent, child) {
        const removed = parent.removed;
        null === removed ? (parent.removed = [child]) : removed.push(child);
      }
      const owner = make(0), first = make(1), second = make(2);
      function invoke(slot) { remove(owner, slot.child); }
      function call(operation, slot) { operation(slot); }
      call(invoke, {child: first});
      call(invoke, {child: second});
      ${extra}
      console.log(owner.removed[0] === first, owner.removed[1] === second, owner.removed[2] === undefined);
    `
        ]
      ])
    })
  const compiled = build('')
  assert.ok(compiled.source, JSON.stringify(compiled.refusals))
  const body = compiled.irBodies?.find((one) => one.functionName === 'remove')
  assert.ok(body)
  const call = [...body.blocks.values()].flatMap(allOperationsOf).find((operation) => operation.kind === 'call')
  assert.ok(call?.kind === 'call')
  const pack = call.arguments[0]?.representation
  assert.ok(pack?.kind === 'array-object' && pack.element.kind === 'optional' && pack.element.payload.kind === 'native-record-ref')
  const opaque = build('call(invoke, {child: unknown()});')
  assert.ok(opaque.refusals.some((refusal) => refusal.owner?.startsWith('remove(child)')))
})

test('a proven ternary merges only the selected arm after evaluating its condition', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  for (const [result, incoming] of [
    ['false', 1],
    ['true', 1],
    ['throws', 2]
  ] as const) {
    const compiled = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `export {};
          function decide(throws) {
            console.log(111);
            if (Math.random() > 0.9) throw Error('guard throws');
            return ${result};
          }
          console.log(decide(Math.random() > 0.5) ? 222 : 333);`
        ]
      ])
    })
    assert.ok(compiled.source, JSON.stringify([...compiled.diagnostics.diagnostics, ...compiled.refusals, ...compiled.emissionRefusals]))
    assert.match(compiled.source, /111/)
    assert.match(compiled.source, /guard throws/)
    assert.equal(compiled.source.includes('222'), result !== 'false')
    assert.equal(compiled.source.includes('333'), result !== 'true')
    const merges = (compiled.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
    assert.ok(merges.some((operation) => operation.kind === 'phi' && operation.incoming.length === incoming))
  }
})

test('a native recursive traversal can start from an immutable erased property snapshot', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const hostFile = resolve('test/fixtures/global-this-host-bindings.d.ts')
  const declarations = `interface NativeNode {
    /** @gea-host-read-ordinary-or-null */
    readonly parent: NativeNode | null;
    readonly nodeType: number;
  }
  declare const nativeStart: NativeNode;`
  const analyze = (seed: string, alternate = 'false', annotation = '') => {
    const source = `export {};
      ${annotation}
      function walk(inner) {
        return inner && inner.nodeType === 3 ? walk(inner.parent) : ${alternate};
      }
      let state = null;
      function install(seed) { state = {focused: seed.parent}; }
      function start() {
        const view = state;
        const prior = view.focused;
        return prior && walk(prior);
      }
      install(${seed}); console.log(start());`
    const options = { allowJs: true, target: ts.ScriptTarget.ES2022, strictNullChecks: true }
    const host = ts.createCompilerHost(options)
    const originalRead = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry
        ? ts.createSourceFile(name, source, version, true)
        : resolve(name) === hostFile
          ? ts.createSourceFile(name, declarations, version, true)
          : originalRead(name, version, ...rest)
    const program = ts.createProgram([entry, hostFile], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    attachDeferredIntrinsicProtocolLedger(flow, createDeferredIntrinsicProtocolLedger())
    attachSourceNativeGlobals(
      flow,
      new Map([
        [
          'nativeStart',
          {
            declarationName: 'nativeStart',
            declarationFileName: hostFile,
            resultProperties: { parent: { parent: 'sidecar-owner-or-null', nodeType: [1, 3] } }
          }
        ]
      ])
    )
    const census = censusParameterBindings(checker, [file], wholeProgram, undefined, undefined, flow)
    const walk = file.statements.find((statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === 'walk')
    assert.ok(walk && ts.isFunctionDeclaration(walk))
    const parameter = walk.parameters[0]!
    const type = census.typeAt(parameter)
    return type ? checker.typeToString(type) : null
  }
  assert.equal(analyze('nativeStart'), 'NativeNode | null')
  assert.notEqual(analyze('Math.random() ? nativeStart : {parent: {nodeType: 3}}'), 'NativeNode | null')
  assert.notEqual(analyze('nativeStart', 'inner ? walk(inner.nodeType) : false'), 'NativeNode | null')
  assert.notEqual(analyze('nativeStart', 'false', '/** @param {any} inner */'), 'NativeNode | null')
})

test('a proved abrupt argument does not add its stated dynamic carrier to a native formal', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const hostFile = resolve('test/fixtures/global-this-host-bindings.d.ts')
  const declarations = `interface NativeRoot { readonly ownerDocument: NativeDocument; }
    interface NativeDocument { readonly body: NativeRoot; }
    declare const nativeDocument: NativeDocument;`
  const infer = (holder: string) => {
    const source = `export {};
      function observe(root) { console.log(root.ownerDocument); }
      observe(nativeDocument.body);
      const holder = ${holder};
      try { observe(holder.root); } catch { console.log('argument failed'); }`
    const options = { allowJs: true, target: ts.ScriptTarget.ES2022, strictNullChecks: true }
    const host = ts.createCompilerHost(options)
    const originalRead = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry
        ? ts.createSourceFile(name, source, version, true)
        : resolve(name) === hostFile
          ? ts.createSourceFile(name, declarations, version, true)
          : originalRead(name, version, ...rest)
    const program = ts.createProgram([entry, hostFile], options, host)
    const checker = program.getTypeChecker()
    const file = program.getSourceFile(entry)!
    const flow = indexValueFlow(checker, [file], wholeProgram)
    attachDeferredIntrinsicProtocolLedger(flow, createDeferredIntrinsicProtocolLedger())
    attachSourceNativeGlobals(
      flow,
      new Map([
        [
          'nativeDocument',
          {
            declarationName: 'nativeDocument',
            declarationFileName: hostFile,
            resultProperties: { body: { ownerDocument: 'owning-singleton' } }
          }
        ]
      ])
    )
    const receiver = file.statements.find(ts.isFunctionDeclaration)!.parameters[0]!
    const attempt = file.statements.find(ts.isTryStatement)!.tryBlock.statements[0]!
    assert.ok(ts.isExpressionStatement(attempt) && ts.isCallExpression(attempt.expression))
    const actual = attempt.expression.arguments[0]!
    const census = censusParameterBindings(
      checker,
      [file],
      wholeProgram,
      {
        ...emptyParameterBindingCensus,
        statedTypeAt: (node) => (node === actual ? checker.getAnyType() : null)
      },
      undefined,
      flow
    )
    const type = census.typeAt(receiver)
    return { type: type && checker.typeToString(type), inputs: census.argumentsAt?.(receiver)?.map((node) => node.getText()) }
  }
  assert.deepEqual(infer('null'), { type: 'NativeRoot', inputs: ['nativeDocument.body'] })
  assert.deepEqual(infer('{ root: nativeDocument.body }'), { type: 'any', inputs: ['nativeDocument.body', 'holder.root'] })
  assert.deepEqual(infer('JSON.parse("{}")'), { type: 'any', inputs: ['nativeDocument.body', 'holder.root'] })
})

test('a direct call shares its selected native field return with the function ABI', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const hostFile = resolve('test/fixtures/global-this-host-bindings.d.ts')
  const infer = (call: string, before = '') => {
    const source = `export {};
      function Holder(tag, value) { this.tag = tag; this.value = value; }
      const native = new Holder(5, nativeStart.node);
      const foreign = new Holder(3, {container: nativeStart.node});
      function select(holder) {
        const tag = holder.tag;
        if (5 === tag || 6 === tag) return holder.value;
        throw Error('missing');
      }
      const input = Math.random() > 0.5 ? native : foreign;
      ${before}
      ${call};`
    const options = { allowJs: true, target: ts.ScriptTarget.ES2022, strictNullChecks: true }
    const host = ts.createCompilerHost(options)
    const originalRead = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry
        ? ts.createSourceFile(name, source, version, true)
        : resolve(name) === hostFile
          ? ts.createSourceFile(
              name,
              `interface NativeNode { readonly nodeType: number }
               interface NativeRoot {
                 /** @gea-host-read-ordinary-result */ readonly node: NativeNode
               }
               declare const nativeStart: NativeRoot;`,
              version,
              true
            )
          : originalRead(name, version, ...rest)
    const program = ts.createProgram([entry, hostFile], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    const ledger = createDeferredIntrinsicProtocolLedger()
    attachDeferredIntrinsicProtocolLedger(flow, ledger)
    attachSourceNativeGlobals(
      flow,
      new Map([['nativeStart', { declarationName: 'nativeStart', declarationFileName: hostFile, resultProperties: { node: {} } }]])
    )
    const parameters = censusParameterBindings(checker, [file], wholeProgram, undefined, undefined, flow)
    const { returns } = composeReturnBindings(checker, [file], wholeProgram, parameters, undefined, flow)
    const statement = file.statements.at(-1)!
    assert.ok(ts.isExpressionStatement(statement))
    const type = ledger.capture(() => returns.projectedNativeCallTypeAt?.(statement.expression)).value
    return type ? checker.typeToString(type) : null
  }
  assert.equal(infer('select(input)'), 'NativeNode')
  assert.equal(infer('select?.(input)'), null)
  assert.equal(infer('Reflect.apply(select, undefined, [input])'), null)
  assert.equal(infer('select(input)', 'select = (holder) => holder.value;'), null)
})

test('a closed native ternary snapshot retains both authenticated carriers', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const hostFile = resolve('test/fixtures/global-this-host-bindings.d.ts')
  const infer = (origin: string, before = '', later = '') => {
    const source = `export {};
      ${before}
      function read(holder) { return holder.node; }
      function capture(flag) {
        let selected = flag ? read(${origin}) : nativeWindow;
        ${later}
        return selected;
      }
      capture(Math.random() > 0.5);`
    const declarations = `
      interface NativeNode { readonly nodeType: number }
      interface NativeWindow { readonly documentMarker: number }
      interface NativeRoot {
        /** @gea-host-read-ordinary-result */ readonly node: NativeNode
      }
      declare const nativeRoot: NativeRoot;
      declare const nativeWindow: NativeWindow;
      declare function opaqueRoot(): NativeRoot;
    `
    const options = { allowJs: true, target: ts.ScriptTarget.ES2022, strictNullChecks: true }
    const host = ts.createCompilerHost(options)
    const originalRead = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry
        ? ts.createSourceFile(name, source, version, true)
        : resolve(name) === hostFile
          ? ts.createSourceFile(name, declarations, version, true)
          : originalRead(name, version, ...rest)
    const program = ts.createProgram([entry, hostFile], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    const identities = createIdentityTable(program, checker)
    const taint = new HostMutationTaint()
    if (before) {
      const replacement = file.statements[1]
      assert.ok(replacement && ts.isExpressionStatement(replacement) && ts.isBinaryExpression(replacement.expression))
      const read = replacement.expression.left
      const symbol = checker.getSymbolAtLocation(read)
      const id = symbol && identities.symbolValueDeclarationId(symbol, read)
      assert.ok(id)
      taint.taintBinding(id)
    }
    const ledger = createDeferredIntrinsicProtocolLedger(
      (requirement) =>
        failedIntrinsicProtocolRequirements(
          {
            checker,
            identities,
            globalHostMutationTaint: taint,
            isStandardLibraryDeclaration: (declaration) => program.isSourceFileDefaultLibrary(declaration.getSourceFile())
          },
          [requirement]
        ).length === 0
    )
    attachDeferredIntrinsicProtocolLedger(flow, ledger)
    attachSourceNativeGlobals(
      flow,
      new Map([
        ['nativeRoot', { declarationName: 'nativeRoot', declarationFileName: hostFile, resultProperties: { node: {} } }],
        ['nativeWindow', { declarationName: 'nativeWindow', declarationFileName: hostFile, nativeCarrierHasSingletonIdentity: true }]
      ])
    )
    const census = censusLocalBindings(checker, [file], wholeProgram, emptyParameterBindingCensus, undefined, flow)
    const capture = file.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === 'capture')
    assert.ok(capture && ts.isFunctionDeclaration(capture) && capture.body)
    const selected = capture.body.statements[0]!
    assert.ok(ts.isVariableStatement(selected))
    const declaration = selected.declarationList.declarations[0]!
    assert.ok(declaration.initializer)
    const type = census.preferredTypeAt(declaration.initializer)
    return type ? (type.isUnion() ? type.types : [type]).map((arm) => checker.typeToString(arm)).sort() : null
  }
  assert.deepEqual(infer('nativeRoot'), ['NativeNode', 'NativeWindow'])
  assert.equal(infer('opaqueRoot()'), null)
  assert.equal(infer('nativeRoot', 'nativeWindow = { documentMarker: 2 };'), null)
  assert.equal(infer('nativeRoot', '', 'selected = [];'), null)
})

test('a native traversal formal retains a singleton entry beside the wider node storage', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const hostFile = resolve('test/fixtures/global-this-host-bindings.d.ts')
  const declarations = `
    interface NativeNode {
      /** @gea-host-read-ordinary-or-null */
      readonly parent: NativeNode | null;
      readonly marker: number;
    }
    interface NativeLeaf extends NativeNode { readonly leafMarker: number; }
    interface AlternateRoot { readonly alternate: number; }
    declare const alternate: AlternateRoot;
    declare const factory: {
      /** @gea-host-fresh-ordinary-result */
      make(kind: 'leaf'): NativeLeaf;
      /** @gea-host-fresh-ordinary-result */
      make(kind: 'node'): NativeNode;
    };
  `
  const analyze = (mutation = '', backedge = 'cursor.parent') => {
    const source = `export {};
      function walk(cursor) {
        ${mutation}
        for (let link = cursor.parent; link;) {
          cursor = link;
          link = ${backedge};
        }
        return cursor;
      }
      walk(factory.make('leaf'));
      walk(Math.random() > 0.5 ? factory.make('node') : alternate);
    `
    const options = { allowJs: true, target: ts.ScriptTarget.ES2022, strictNullChecks: true }
    const host = ts.createCompilerHost(options)
    const read = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry
        ? ts.createSourceFile(name, source, version, true)
        : resolve(name) === hostFile
          ? ts.createSourceFile(name, declarations, version, true)
          : read(name, version, ...rest)
    const program = ts.createProgram([entry, hostFile], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    attachDeferredIntrinsicProtocolLedger(flow, createDeferredIntrinsicProtocolLedger())
    attachSourceNativeGlobals(
      flow,
      new Map([
        [
          'factory',
          {
            declarationName: 'factory',
            declarationFileName: hostFile,
            resultsInitiallyClosedPropertySurface: ['make'],
            resultProperties: { make: { parent: 'sidecar-owner-or-null' } }
          }
        ],
        ['alternate', { declarationName: 'alternate', declarationFileName: hostFile, initiallyClosedPropertySurface: true }]
      ])
    )
    const census = censusParameterBindings(checker, [file], wholeProgram, undefined, undefined, flow)
    const walk = file.statements.find(ts.isFunctionDeclaration)
    assert.ok(walk)
    const formal = walk.parameters[0]!
    const locals = censusLocalBindings(checker, [file], wholeProgram, census, undefined, flow)
    const loop = walk.body?.statements.find(ts.isForStatement)
    assert.ok(loop?.initializer && ts.isVariableDeclarationList(loop.initializer))
    const local = locals.preferredTypeAt(loop.initializer.declarations[0]!)
    return {
      formal: census
        .unionArmsAt(formal)
        ?.map((type) => checker.typeToString(type))
        .sort(),
      local: local && checker.typeToString(local)
    }
  }
  const exact = analyze()
  assert.deepEqual(exact, { formal: ['AlternateRoot', 'NativeNode', 'null', 'undefined'], local: 'NativeNode | null | undefined' })
  assert.notDeepEqual(analyze('if (Math.random() > 0.5) cursor = { parent: null, marker: 0 };').formal, exact.formal)
  assert.notEqual(analyze('', '{ parent: null, marker: 0 }').local, exact.local)
})

test('a selected nested native field keeps its carrier through an immutable local argument', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const hostFile = resolve('test/fixtures/global-this-host-bindings.d.ts')
  const analyze = (intervening: string, forward = 'use(snapshot)') => {
    const source = `export {};
      function Root(container) { this.containerInfo = container; }
      function Fiber(tag, stateNode, parent) { this.tag = tag; this.stateNode = stateNode; this.return = parent; }
      const native = nativeDocument.make();
      const root = new Fiber(3, new Root(native), null);
      const child = new Fiber(5, native, root);
      const tail = new Fiber(7, 42, child);
      function isHostParent(parent) { return 5 === parent.tag || 3 === parent.tag || 4 === parent.tag; }
      function use(container) { return container.nodeType; }
      function place(finished) {
        let hostParent = null;
        for (let parent = finished.return; parent !== null; parent = parent.return) {
          if (isHostParent(parent)) { hostParent = parent; break; }
        }
        if (hostParent === null) throw Error('missing');
        switch (hostParent.tag) {
          case 3: case 4: var snapshot = hostParent.stateNode.containerInfo; return ${forward};
          case 5: return use(hostParent.stateNode);
        }
      }
      ${intervening}
      place(Math.random() > 0.5 ? tail : child);`
    const options = { allowJs: true, target: ts.ScriptTarget.ES2022, strictNullChecks: true }
    const host = ts.createCompilerHost(options)
    const originalRead = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry
        ? ts.createSourceFile(name, source, version, true)
        : resolve(name) === hostFile
          ? ts.createSourceFile(
              name,
              `
             interface NativeNode { readonly nodeType: number }
             interface NativeDocument {
               /** @gea-host-fresh-ordinary-result */
               make(): NativeNode;
             }
             declare const nativeDocument: NativeDocument;`,
              version,
              true
            )
          : originalRead(name, version, ...rest)
    const program = ts.createProgram([entry, hostFile], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    attachDeferredIntrinsicProtocolLedger(flow, createDeferredIntrinsicProtocolLedger())
    attachSourceNativeGlobals(
      flow,
      new Map([['nativeDocument', { declarationName: 'nativeDocument', declarationFileName: hostFile, resultProperties: { make: {} } }]])
    )
    const parameters = censusParameterBindings(checker, [file], wholeProgram, undefined, undefined, flow)
    const locals = censusLocalBindings(checker, [file], wholeProgram, parameters, undefined, flow)
    let snapshot: ts.VariableDeclaration | undefined
    const visit = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'snapshot') snapshot = node
      ts.forEachChild(node, visit)
    }
    visit(file)
    const type = snapshot && locals.preferredTypeAt(snapshot)
    return type ? checker.typeToString(type) : null
  }
  assert.equal(analyze(''), 'NativeNode')
  assert.notEqual(analyze('if (Math.random() > 0.5) Object.defineProperty(root.stateNode, "containerInfo", { value: 7 });'), 'NativeNode')
  assert.notEqual(analyze('', '(snapshot = { nodeType: 8 }, use(snapshot))'), 'NativeNode')
})

test('an immutable owning-singleton read keeps the receiver of its native alias Get', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const hostFile = resolve('test/fixtures/global-this-host-bindings.d.ts')
  const analyze = (member = 'defaultView', intervening = '', actual = 'element', mutatePrototype = false) => {
    const source = `export {};
      const element = nativeDocument.make();
      ${mutatePrototype ? 'Object.setPrototypeOf(element, {ownerDocument: {}});' : ''}
      function read(root) {
        let prior = root.ownerDocument;
        ${intervening}
        return prior && prior.${member};
      }
      read(${actual});`
    const declarations = `
      interface NativeWindow { readonly marker: number }
      interface NativeNode { readonly ownerDocument: NativeDocument }
      interface NativeDocument {
        readonly defaultView: NativeWindow;
        /** @gea-host-fresh-ordinary-result */
        make(): NativeNode;
      }
      declare const nativeWindow: NativeWindow;
      declare const nativeDocument: NativeDocument;`
    const options = { allowJs: true, target: ts.ScriptTarget.ES2022, strictNullChecks: true }
    const host = ts.createCompilerHost(options)
    const originalRead = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry
        ? ts.createSourceFile(name, source, version, true)
        : resolve(name) === hostFile
          ? ts.createSourceFile(name, declarations, version, true)
          : originalRead(name, version, ...rest)
    const program = ts.createProgram([entry, hostFile], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    const taint = new HostMutationTaint()
    if (mutatePrototype) {
      const replacement = file.statements.find(ts.isExpressionStatement)!
      taint.taintSurface(everyKey, replacement.expression)
    }
    attachDeferredIntrinsicProtocolLedger(
      flow,
      createDeferredIntrinsicProtocolLedger(
        (requirement) =>
          failedIntrinsicProtocolRequirements(
            {
              checker,
              identities: createIdentityTable(program, checker),
              globalHostMutationTaint: taint,
              isStandardLibraryDeclaration: (declaration) => program.isSourceFileDefaultLibrary(declaration.getSourceFile())
            },
            [requirement]
          ).length === 0
      )
    )
    attachSourceNativeGlobals(
      flow,
      new Map([
        ['nativeWindow', { declarationName: 'nativeWindow', declarationFileName: hostFile, nativeCarrierHasSingletonIdentity: true }],
        [
          'nativeDocument',
          {
            declarationName: 'nativeDocument',
            declarationFileName: hostFile,
            nativeCarrierHasSingletonIdentity: true,
            singletonPropertyAliases: { defaultView: 'nativeWindow' },
            resultsInitiallyClosedPropertySurface: ['make'],
            resultProperties: { make: { ownerDocument: 'owning-singleton' } }
          }
        ]
      ])
    )
    const locals = censusLocalBindings(checker, [file], wholeProgram, emptyParameterBindingCensus, undefined, flow)
    const fn = file.statements.find(ts.isFunctionDeclaration)
    const statement = fn?.body?.statements[0]
    assert.ok(statement && ts.isVariableStatement(statement))
    const storage = locals.preferredTypeAt(statement.declarationList.declarations[0]!)
    return storage ? checker.typeToString(storage) : null
  }
  assert.equal(analyze(), 'NativeDocument')
  assert.notEqual(analyze('other'), 'NativeDocument')
  assert.notEqual(analyze('defaultView', 'prior = {defaultView: {marker: 7}};'), 'NativeDocument')
  assert.notEqual(analyze('defaultView', '', 'Math.random() ? element : {ownerDocument: {defaultView: {marker:7}}}'), 'NativeDocument')
  assert.notEqual(analyze('defaultView', '', 'element', true), 'NativeDocument')
})

test('a proven unentered recursive rebind leaves the native incoming parameter carrier intact', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const hostFile = resolve('test/fixtures/global-this-host-bindings.d.ts')
  const analyze = (type: string, before = '') => {
    const source = `export {};
      function Item(tag, type, value, child) { this.tag = tag; this.type = type; this.value = value; this.child = child; }
      const leaf = new Item(5, 'leaf', null, null);
      const root = new Item(27, ${type}, {foreign: true}, leaf);
      function isRootScope(type) { return 'root' === type; }
      ${before}
      function visit(node, parent) {
        const tag = node.tag;
        if (5 === tag) return parent.ownerDocument;
        if (27 === tag && (isRootScope(node.type) && (parent = node.value), node.child !== null))
          return visit(node.child, parent);
        return null;
      }
      visit(root, nativeDocument.make());`
    const declarations = `
      interface NativeNode { readonly ownerDocument: NativeDocument }
      interface NativeDocument {
        /** @gea-host-fresh-ordinary-result */ make(): NativeNode;
      }
      declare const nativeDocument: NativeDocument;`
    const options = { allowJs: true, target: ts.ScriptTarget.ES2022, strictNullChecks: true }
    const host = ts.createCompilerHost(options)
    const originalRead = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry
        ? ts.createSourceFile(name, source, version, true)
        : resolve(name) === hostFile
          ? ts.createSourceFile(name, declarations, version, true)
          : originalRead(name, version, ...rest)
    const program = ts.createProgram([entry, hostFile], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    const ledger = createDeferredIntrinsicProtocolLedger()
    attachDeferredIntrinsicProtocolLedger(flow, ledger)
    attachSourceNativeGlobals(
      flow,
      new Map([
        [
          'nativeDocument',
          {
            declarationName: 'nativeDocument',
            declarationFileName: hostFile,
            nativeCarrierHasSingletonIdentity: true,
            resultsInitiallyClosedPropertySurface: ['make'],
            resultProperties: { make: { ownerDocument: 'owning-singleton' } }
          }
        ]
      ])
    )
    const visit = file.statements.find(
      (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name?.text === 'visit'
    )!
    const census = censusParameterBindings(checker, [file], wholeProgram, undefined, undefined, flow)
    const typeAt = census.typeAt(visit.parameters[1]!)
    return typeAt ? checker.typeToString(typeAt) : null
  }
  assert.equal(analyze("'branch'"), 'NativeNode')
  assert.notEqual(analyze("'root'"), 'NativeNode')
  assert.notEqual(analyze('JSON.parse(input)'), 'NativeNode')
  assert.notEqual(analyze("'branch'", 'isRootScope = () => true;'), 'NativeNode')
})

test('a completed native snapshot retains its carrier across an erased record Get', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const hostFile = resolve('test/fixtures/global-this-host-bindings.d.ts')
  const declarations = `
    interface NativeNode { readonly owner: NativeDocument; readonly tag: number }
    interface NativeDocument {
      /** @gea-host-read-ordinary-or-null */
      readonly active: NativeNode | null
    }
    declare const nativeDocument: NativeDocument;
  `
  const analyze = (value: string, overwrite = '', observation = 'return prior && prior.owner;', aliasSetup?: string) => {
    const source = `export {};
      const sidecar = "__field$" + Math.random();
      let state = null;
      function install() { state = {focus: ${value}}; }
      function inspect() {
        ${aliasSetup === undefined ? '' : `const saved = state; ${aliasSetup}`}
        let prior = ${aliasSetup === undefined ? 'state' : 'saved'}.focus;
        ${overwrite}
        ${observation}
      }
      install(); console.log(inspect());`
    const options = { allowJs: true, target: ts.ScriptTarget.ES2022, strictNullChecks: true }
    const host = ts.createCompilerHost(options)
    const originalRead = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry
        ? ts.createSourceFile(name, source, version, true)
        : resolve(name) === hostFile
          ? ts.createSourceFile(name, declarations, version, true)
          : originalRead(name, version, ...rest)
    const program = ts.createProgram([entry, hostFile], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    attachDeferredIntrinsicProtocolLedger(flow, createDeferredIntrinsicProtocolLedger())
    attachSourceNativeGlobals(
      flow,
      new Map([
        [
          'nativeDocument',
          {
            declarationName: 'nativeDocument',
            declarationFileName: hostFile,
            resultProperties: { active: { owner: 'owning-singleton' } }
          }
        ]
      ])
    )
    const census = censusLocalBindings(checker, [file], wholeProgram, emptyParameterBindingCensus, undefined, flow)
    const body = file.statements.find((statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === 'inspect')
    assert.ok(body && ts.isFunctionDeclaration(body))
    const snapshot = body.body!.statements.find(
      (statement) => ts.isVariableStatement(statement) && statement.declarationList.declarations[0]?.name.getText() === 'prior'
    )!
    assert.ok(ts.isVariableStatement(snapshot))
    const declaration = snapshot.declarationList.declarations[0]!
    const type = census.preferredTypeAt?.(declaration)
    return type ? checker.typeToString(type) : null
  }
  assert.equal(analyze('nativeDocument.active'), 'NativeNode | null')
  assert.notEqual(analyze('Math.random() ? nativeDocument.active : {owner: {}}'), 'NativeNode | null')
  assert.notEqual(analyze('nativeDocument.active', 'prior = {owner: {}};'), 'NativeNode | null')
  const store = 'prior[sidecar] = 4;'
  assert.equal(analyze('nativeDocument.active', '', store), 'NativeNode | null')
  assert.notEqual(analyze('Math.random() ? nativeDocument.active : {owner: {}}', '', store), 'NativeNode | null')
  const fieldObservation = 'return prior?.tag;'
  assert.equal(analyze('nativeDocument.active', '', fieldObservation, ''), 'NativeNode | null')
  assert.notEqual(analyze('nativeDocument.active', '', fieldObservation, 'saved.focus = { tag: 7 };'), 'NativeNode | null')
  assert.notEqual(analyze('nativeDocument.active', 'prior = { tag: 7 };', fieldObservation, ''), 'NativeNode | null')
})

test('a later numeric loop counter does not become an earlier descriptor local layout', () => {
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
          let total = 0;
          function create(n) { return {value: n, stack: 'trace'}; }
          function report(items, handlers, active) {
            try {
              for (let i=0; i<items.length; i++) {
                var cursor = items[i];
                total += cursor.value + cursor.stack.length;
              }
            } finally { total += 1; }
            if (active) for (cursor=0; cursor<handlers.length; cursor++) total += handlers[cursor];
          }
          report([create(5)], [1], true); console.log(total);`
      ]
    ])
  })
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
})

test('a loop cursor adopts the same authenticated native shape from its initializer and backedge', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const declarationFile = resolve('test/fixtures/global-this-host-bindings.d.ts')
  const declarations = `interface NativeNode {
    /** @gea-host-read-ordinary-or-null */
    readonly parent: NativeNode | null;
    readonly marker: number;
  }
  declare const nativeStart: NativeNode;`
  const analyze = (backedge: string, exit = 'return false;') => {
    const source = `export {};
      function scan(seed, n) {
        for (var cursor = seed.parent; cursor && n--; ) {
          if (cursor.marker) return true;
          cursor = ${backedge};
        }
        ${exit}
      }
      scan(nativeStart, 2);`
    const options = { allowJs: true, target: ts.ScriptTarget.ES2022, strictNullChecks: true }
    const host = ts.createCompilerHost(options)
    const originalRead = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry
        ? ts.createSourceFile(name, source, version, true)
        : resolve(name) === declarationFile
          ? ts.createSourceFile(name, declarations, version, true)
          : originalRead(name, version, ...rest)
    const program = ts.createProgram([entry, declarationFile], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    attachDeferredIntrinsicProtocolLedger(flow, createDeferredIntrinsicProtocolLedger())
    attachSourceNativeGlobals(flow, new Map([['nativeStart', { declarationName: 'nativeStart', declarationFileName: declarationFile }]]))
    const census = censusLocalBindings(checker, [file], wholeProgram, undefined, undefined, flow)
    let receiver: ts.Identifier | undefined
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.name.text === 'marker') receiver = node.expression
      ts.forEachChild(node, visit)
    }
    visit(file)
    assert.ok(receiver)
    assert.equal(checker.getTypeAtLocation(receiver).flags, ts.TypeFlags.Any)
    const type = census.preferredTypeAt(receiver)
    return type ? checker.typeToString(type) : null
  }
  assert.equal(analyze('seed.parent'), 'NativeNode | null')
  assert.equal(analyze('{marker: 7}'), null)
  assert.equal(analyze('seed.parent', 'return cursor;'), null)
})

test('a completed property snapshot keeps undefined distinct across a strict null guard', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    let active = null;
    function Node(tag) { this.tag = tag; this.sibling = null; }
    function make(tag) { return new Node(tag); }
    function install(owner, next) { owner.sibling = next; }
    function resume(root, again) {
      active = root;
      for (; null !== active && again--; ) {
        switch (active.tag) {
          case 5:
            var hostFiber = root;
            var sibling = hostFiber.sibling;
            if (null !== sibling) active = sibling;
            else active = null;
            return;
        }
      }
    }
    const first = make(5), second = make(5), third = make(5);
    install(first, second);
    install(third, undefined);
    resume(first, 1); resume(third, 1); resume(second, 1);
    console.log(active === null);`
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  const representations = [...result.graph.operations.values()]
    .filter((operation) => result.textOfNode(nodeOfOperation(operation.id)) === 'sibling')
    .flatMap((operation) => operation.results.map((value) => result.representations.plan.selected.get(value.id)))
  assert.ok(representations.length > 0)
  for (const representation of representations) {
    assert.ok(representation?.kind === 'tagged-union')
    assert.deepEqual(representation.arms.map((arm) => arm.value.kind).sort(), ['native-record-ref', 'null', 'undefined'])
  }
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
})

test('all closed callers of an array parameter share the physical element layout', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    function numeric(queue) { queue.push({ event: 7, listeners: ['n'] }); }
    function textual(queue) { queue.push({ event: 's', listeners: ['t'] }); }
    function label(queue) { return queue[0].event; }
    const first = []; numeric(first);
    const second = []; textual(second);
    if (label(first) !== 7 || label(second) !== 's') throw new Error('one array layout');`
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
  assert.ok(!result.refusals.some((refusal) => refusal.key === 'census:return:return-member-not-found'))
})

test('a captured intrinsic call uses the original method carrier after its initializer', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    var value = 7, copy = Object.assign;
    const target = { value: 1 };
    copy(target, { value });
    if (target.value !== 7) throw new Error('copy');`
  const run = (text: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([[entry, text]])
    })
  const closed = run(source)
  assert.ok(closed.source, JSON.stringify([...closed.diagnostics.diagnostics, ...closed.refusals, ...closed.emissionRefusals]))
  const early = run(source.replace('var value', 'copy({}, {}); var value'))
  const copies = [...early.graph.operations.values()].filter(
    (operation) => operation.family === 'invocation' && operation.intrinsicMutation === 'object-assign'
  )
  assert.equal(copies.length, 1)
  assert.equal(early.source, null)
  assert.deepEqual(
    early.refusals.map(({ key }) => key),
    ['call-abi:native-own-assignment']
  )
})

test('a captured bulk copy returns its original native target through function and cell bindings', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
          export {};
          var copy = Object.assign;
          function merged(source) {
            var target = { value: 1 };
            const assigned = copy(target, source);
            return assigned;
          }
          const result = merged({ extra: 'text' });
          console.log(result.value);`
      ]
    ])
  })
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
  assert.deepEqual(result.refusals, [])
  assert.match(result.source, /gea::nativeObjectDataSet<[^>]+>\([^,]+, gea::PropertyKey::string\("extra"\)/)
  const operations = (result.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const call = operations.find((operation) => operation.kind === 'call' && operation.hostTemplate === 'object-assign')
  assert.ok(call?.kind === 'call' && call.lineage !== null && call.nativeOwnAssignment !== undefined)
  const definitionOf = (value: typeof call.callee.value) => operations.find((one) => resultOfIrOperation(one)?.id === value) ?? null
  const read = definitionOf(call.callee.value)
  assert.ok(read?.kind === 'binding-read')
  const aliases = new Map([[read.declaration, { protocol: 'ObjectConstructor', member: 'assign' }]])
  const semantic = result.graph.operations.get(result.graph.results.get(call.lineage)!)
  assert.ok(semantic?.family === 'invocation' && semantic.intrinsicMutation === 'object-assign')
  const rendering = {
    graph: result.graph,
    plan: result.representations.plan,
    deriver: result.representations.deriver,
    placements: result.projection.placements,
    hostMembers: coreHostMembers,
    hostMethodAliasDeclarations: new Set([read.declaration])
  }
  assert.equal(authenticatedCapturedBulkAssignmentCall(call, semantic, rendering, definitionOf, aliases), true)
  const { intrinsicMutation: _proof, ...withdrawn } = semantic
  const { hostTemplate: _marker, ...unmarked } = call
  const graph = { ...result.graph, operations: new Map(result.graph.operations).set(semantic.id, withdrawn) }
  assert.equal(actualHostAliasTemplateOf(definitionOf(unmarked.callee.value), aliases), 'object-assign')
  assert.equal(authenticatedCapturedBulkAssignmentCall(unmarked, withdrawn, { ...rendering, graph }, definitionOf, aliases), false)
})

const nullSetThrowsIn = (result: ReturnType<typeof compile>): number => {
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
  return result.source.split('\n').filter((line) => line.includes('throwGetPropertyOfNullish<') && line.includes('"null", "set"')).length
}

test('proven branch outcomes retain condition evaluation and keep reachable arms', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    let evaluations = 0;
    function select(kind) { evaluations++; return kind === 3; }
    if (false) { const absent = null; absent.slot = 9; }
    if (select(2)) { const absent = null; absent.slot = 9; }
    else { evaluations += 2; }
    if (evaluations !== 3) throw new Error('branch evaluation');`
  const run = (text: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([[entry, text]])
    })
  assert.equal(nullSetThrowsIn(run(source)), 0)
  const reached = run(source.replace('select(2)', 'select(3)'))
  assert.equal(nullSetThrowsIn(reached), 1)
  const mixed = run(`${source}\nselect(3);`)
  assert.equal(nullSetThrowsIn(mixed), 1)
})

test('closed switch inputs omit impossible entry tests and retain fallthrough and default', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    function select(kind) {
      let total = 0;
      switch (kind) {
        case 3: {
          const absent = null;
          absent.slot = 9;
          break;
        }
        case 1:
          total += 5;
        case 2:
          total += 7;
          break;
        default:
          total = 1;
      }
      return total;
    }
    if (select(1) !== 12 || select(2) !== 7 || select(10) !== 1) throw new Error('switch dispatch');`
  const run = (text: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([[entry, text]])
    })
  assert.equal(nullSetThrowsIn(run(source)), 0)
  const reached = run(`${source}\nselect(3);`)
  assert.equal(nullSetThrowsIn(reached), 1)
})

test('a closure projects the callable arm selected by its caller frame', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    function Counter() { this.count = 1 }
    function Alternate() { this.marker = 0 }
    Alternate.prototype.marker = 2
    Reflect.construct(Alternate, [])
    function read() { return 2 }
    function invoke(fn, construct) {
      if (!fn) return
      const callback = { run: function () { if (construct) Reflect.construct(fn, [], Alternate); else fn() } }
      callback.run()
    }
    invoke(Counter, true)
    invoke(read, false)`
  const nullable = source.replace('invoke(read, false)', 'invoke(null, false)')
  for (const input of [
    source,
    nullable,
    nullable.replace('if (construct) Reflect.construct(fn, [], Alternate); else fn()', 'Reflect.construct(fn, [], Alternate)')
  ]) {
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([[entry, input]])
    })
    assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
  }
})

test('a collection stored and returned by an assignment keeps one native element layout', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    let shared = null;
    let empty = null;
    let evaluations = 0;
    function install() {
      if (shared === null) {
        const forwarded = (++evaluations, shared = []);
        function append(value) { forwarded.push(value); }
        append(7);
      }
    }
    install();
    function installEmpty() {
      if (empty === null) {
        const forwarded = (empty = []);
        if (forwarded.length !== 0) throw new Error('empty array');
      }
    }
    installEmpty();
    if (shared?.[0] !== 7 || evaluations !== 1) throw new Error('shared array');`
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.deepEqual(result.diagnostics.diagnostics, [])
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
})

test('a nullable binding and its open array allocation share the same element storage', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    let items = null;
    function install() {
      if (items === null) {
        const current = (items = []);
        return { append(value) { current.push(value); } };
      }
    }
    const holder = install();
    console.log(typeof holder);`
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
})

test('a nullable array with no completing stores retains the same empty layout in its binding', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    let events = null;
    let held = null;
    function install(thenable) {
      if (events === null) {
        const queue = (events = []);
        held = { then(resolve) { queue.push(resolve); } };
      }
      thenable.then(flush, flush);
    }
    function flush() {
      const used = events;
      events = null;
      if (used !== null) for (let i = 0; i < used.length; i++) (0, used[i])();
    }
    install({ then(fn) { fn(); } });
    flush();`
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
})

test('a fresh array return can enter an inferred result array with a wider element type', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    function sample(ready) {
      const payload = JSON.parse('1');
      if (ready) return [String(payload), payload];
      return [null, null];
    }
    const stack = sample(Math.random() > 0.5);
    if (stack[0] && stack[1]) console.log(stack[0]);`
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
})

test('successive reads of a reused local retain native timer, callback and record storage', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    let active = null;
    function make(root) { return { count: root.value }; }
    function prepare(root) {
      var handle = root.timer;
      -1 !== handle && ((root.timer = -1), clearTimeout(handle));
      handle = root.cancel;
      null !== handle && ((root.cancel = null), handle());
      active = handle = make(root);
      return handle;
    }
    prepare({ value: 3, timer: 1, cancel: () => {} });`
  const build = (input: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([[entry, input]])
    })
  const result = build(source)
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
  const timer = result.source.match(/long long (b\d+);\s+gea::Ref<gea_record_type_\d+> (b\d+);\s+\1 = \(gea_arg_0->timer\);/)
  assert.ok(timer)
  const [, handle, record] = timer
  const prepare = result.source.slice(timer.index, result.source.indexOf(`return ${record};`, timer.index) + `return ${record};`.length)
  assert.ok(prepare.includes(`if (!((-(1)) != (${handle}))) goto`))
  assert.match(prepare, /gea_arg_0->timer = [^;]*;[\s\S]*gea::host::clearTimeout\(/)
  assert.match(prepare, /gea::CallableObject<void\(\)> b\d+;/)
  assert.match(prepare, /clearTimeout\([\s\S]*gea_arg_0->cancel\b[\s\S]*gea_arg_0->cancel = [^;]*;[\s\S]*\.call\(\)[\s\S]*return b\d+;/)
  assert.match(prepare, new RegExp(`${record} = \\(gea_body_fn_.*\\);\\s+return ${record};`))

  const branched = build(
    source.replace('active = handle = make(root);', 'if (root.value === 3) active = handle = make(root); else handle = make(root);')
  )
  assert.ok(branched.source, JSON.stringify([...branched.diagnostics.diagnostics, ...branched.refusals, ...branched.emissionRefusals]))
  assert.match(branched.source, /unhomedUnionArm/)
})

test('a private inferred array preserves enclosing record alternatives with different mutable arrays', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const appendAction = 'extractAction(queue, target);'
  const appendClick = 'extractClick(queue, { stateNode: target }, target);'
  for (const [stores, explicit, escaped] of [
    [[appendAction, appendClick], false, false],
    [[appendClick, appendAction], false, false],
    [[appendAction, appendClick], true, false],
    [[appendAction, appendClick], false, true]
  ] as const) {
    const source = `// @ts-nocheck
      export {};
      function createSynthetic() {
        return function Synthetic(name, target) {
          this.name = name;
          this.target = target;
        };
      }
      const Synthetic = createSynthetic();
      function extractAction(queue, target) {
        const event = new Synthetic('action', target);
        queue.push({ event, listeners: [{ instance: null, listener: () => 'action', currentTarget: target }] });
      }
      function extractClick(queue, instance, target) {
        const event = new Synthetic('click', target);
        queue.push({ event, listeners: [{ instance, listener: () => 'click', currentTarget: target }] });
      }
      function dispatch(target) {
        ${explicit ? '/** @type {any[]} */' : ''}
        const queue = [];
        ${escaped ? 'const writer = JSON.parse("null"); writer(queue);' : ''}
        ${stores.join('\n        ')}
        for (let index = 0; index < queue.length; index++) console.log(Boolean(queue[index]));
      }
      dispatch({ id: 1 });`
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([[entry, source]])
    })
    assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
    const operations = (result.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
    const allocated = operations.find((operation) => operation.kind === 'allocate-array-object' && operation.elements.length === 0)
    assert.ok(allocated?.kind === 'allocate-array-object')
    const carrier = allocated.result.representation
    assert.ok(carrier.kind === 'array-object')
    assert.equal(carrier.element.kind === 'tagged-union', !explicit && !escaped)
    if (!explicit && !escaped) assert.ok(result.certificate, JSON.stringify(result.refusals))
  }
})

test('a closed array uses actual writer records when a forwarded member erases the checked layout', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const literal = 'appendLiteral(queue, target);'
  const forwarded = "appendForwarded(queue, new Synthetic('click'), [{ instance: target, listener: () => 'click' }]);"
  for (const [stores, explicit, escaped] of [
    [[literal, forwarded], false, false],
    [[forwarded, literal], false, false],
    [[forwarded, literal], true, false],
    [[forwarded, literal], false, true]
  ] as const) {
    const source = `// @ts-nocheck
      export {};
      function createSynthetic() {
        return function Synthetic(name) { this.name = name; };
      }
      const Synthetic = createSynthetic();
      function appendLiteral(queue, target) {
        queue.push({ event: new Synthetic('action'), listeners: [{ instance: null, listener: () => 'action' }] });
      }
      function appendForwarded(queue, event, listeners) {
        queue.push({ event, listeners });
      }
      function dispatch(target) {
        ${explicit ? '/** @type {any[]} */' : ''}
        const queue = [];
        ${escaped ? 'JSON.parse("null")(queue);' : ''}
        ${stores.join(' ')}
        for (let index = 0; index < queue.length; index++) console.log(Boolean(queue[index]));
      }
      dispatch({ id: 1 });`
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([[entry, source]])
    })
    assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
    const operations = (result.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
    const allocated = operations.find((operation) => operation.kind === 'allocate-array-object' && operation.elements.length === 0)
    assert.ok(allocated?.kind === 'allocate-array-object')
    const carrier = allocated.result.representation
    assert.ok(carrier.kind === 'array-object')
    assert.equal(carrier.element.kind === 'tagged-union', !explicit && !escaped)
    if (!explicit && !escaped) {
      assert.ok(result.certificate, JSON.stringify(result.refusals))
      const read = operations.find((operation) => operation.kind === 'get' && operation.lineage?.includes('|ElementAccessExpression|'))
      assert.ok(read?.kind === 'get')
      const resultType = read.result.representation
      assert.equal((resultType.kind === 'optional' ? resultType.payload : resultType).kind, 'tagged-union')
    }
  }
})

test('a condition assignment selects the array entering a loop until a backedge can replace it', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  for (const [guard, rewritesInLoop, exact] of [
    ['if (committed && ((temp = root.deletions), null !== temp))', false, true],
    ['if (committed && ((temp = root.deletions), null !== temp))', true, false],
    ['if (!committed || ((temp = root.deletions), null === temp)) {} else', false, true],
    ['if (committed && ((temp = root.deletions), null === temp)) {} else', false, false],
    ['if (((temp = root.deletions), !committed)) {} else', false, true]
  ] as const) {
    const source = `// @ts-nocheck
      export {};
      function prepare(root, committed, enabled) {
        var temp = enabled ? { start: 0, end: 0 } : null;
        var saved = { selection: temp };
        var index = 0;
        ${guard}
          for (index = 0; index < temp.length; index++) {
            console.log(Boolean(temp[index]));
            ${rewritesInLoop ? 'temp = root.alternate;' : ''}
          }
        if ((temp = root.alternate) !== null) console.log(Boolean(temp));
        return saved;
      }
      console.log(Boolean(prepare({ deletions: [{ id: 1 }], alternate: { 0: { id: 2 }, length: 1 } }, true, false)));`
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([[entry, source]])
    })
    assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
    const gets = (result.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
    const indexed = gets.filter((operation) => operation.kind === 'get' && operation.lineage?.includes('|ElementAccessExpression|'))
    assert.equal(indexed.length, 1)
    const get = indexed[0]!
    assert.equal(get.kind, 'get')
    if (get.kind !== 'get') continue
    assert.equal(get.receiver.representation.kind === 'array-object', exact, guard)
  }
})

test('inferred storage uses the exact overwritten local value entering it', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    function update(queued, choice) {
      var first, current = null;
      var hidden = queued.enabled === choice;
      if (hidden) console.log(0);
      else (hidden = { value: queued.value, next: null }),
        null === current ? first = current = hidden : current = current.next = hidden;
      console.log(typeof first);
    }
    function collect() { return [{ id: 1 }]; }
    function emit(type) {
      let name = 'start';
      if (type) name = 'end';
      name = collect();
      const event = { listeners: name };
      console.log(Boolean(event));
    }
    update({ enabled: false, value: 3 }, Math.random() > 0.5);
    emit(Math.random() > 0.5);`
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
})

test('a nullable field assignment and its argument share the filled array', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    const parent = { measurements: null };
    function append(held) {
      if (held !== null) held.push(7);
    }
    function visit(held) { append(held); }
    visit(null);
    visit((parent.measurements = []));
    if (parent.measurements[0] !== 7) throw new Error('shared array');`
  for (const body of [source, source.replace('held.push(7)', 'held.push(JSON.parse("7"))')]) {
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([[entry, body]])
    })
    assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
  }
})

test('an inferred null slot includes its owned collection or record store even when the factory is exported', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const check = (stored: string, annotation: string, competingWrite: string) => {
    const source = `// @ts-nocheck
      ${annotation}
      export function make() { return { events: null }; }
      function install(payload) {
        const target = make();
        ${competingWrite}
        target.events = ${stored};
      }
      install(JSON.parse("1"));`
    return compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([[entry, source]])
    })
  }
  for (const [stored, carrier] of [
    ['[payload]', 'array-object'],
    ['{ pending: null, lastRenderedState: payload }', 'record']
  ]) {
    const accepted = check(stored!, '', '')
    assert.ok(accepted.source, JSON.stringify(accepted.refusals))
    for (const result of [
      check(stored!, '/** @returns {{ events: null }} */', ''),
      check(stored!, '', 'target.events = JSON.parse("0");')
    ]) {
      assert.equal(result.source, null)
      assert.ok(result.refusals.some((refusal) => refusal.key.startsWith(`conversion:${carrier}(`) && refusal.key.endsWith('->null')))
    }
  }
})

test('convergence observes argument provenance even when types and binding counts stay unchanged', () => {
  const file = ts.createSourceFile(
    'argument-origins.ts',
    'function take(value) {}\nconst first = Date.prototype; const second = new Date();',
    ts.ScriptTarget.ES2022,
    true
  )
  const take = file.statements[0] as ts.FunctionDeclaration
  const first = (file.statements[1] as ts.VariableStatement).declarationList.declarations[0]!.initializer!
  const second = (file.statements[2] as ts.VariableStatement).declarationList.declarations[0]!.initializer!
  let rounds = 0
  const settled = settleBindingCensus((upstream) => {
    rounds++
    upstream?.argumentsAt?.(take.parameters[0]!)
    const argumentsRead = rounds === 1 ? [first] : [second]
    return { parameters: { ...emptyParameterBindingCensus, argumentsAt: () => argumentsRead }, facts: argumentsRead }
  })
  assert.equal(settled.round, 3, 'equal types do not mean equal source identities')
  assert.deepEqual(settled.facts, [second])
})

test('the composed frontend preserves inferred call targets and their argument writes', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `
    function composedForward(callback, value) { return callback(value) }
    function composedConsume(value) { return value.width }
    console.log(composedForward(composedConsume, { width: 10 }))
  `
  const observed = new Error('composed census observed')
  const observer: CompilerPlugin = {
    name: 'binding-composition-test',
    instantiate: () => ({
      lower: () => false,
      capabilities: noPluginCapabilities,
      producers: (context) => {
        const forward = context.checker.resolveName('composedForward', undefined, ts.SymbolFlags.Value, false)?.valueDeclaration
        const consume = context.checker.resolveName('composedConsume', undefined, ts.SymbolFlags.Value, false)?.valueDeclaration
        assert.ok(forward && ts.isFunctionDeclaration(forward))
        assert.ok(consume && ts.isFunctionDeclaration(consume))
        const statement = forward.body?.statements[0]
        assert.ok(statement && ts.isReturnStatement(statement) && statement.expression && ts.isCallExpression(statement.expression))
        const call = statement.expression
        assert.equal(context.checker.getResolvedSignature(call)?.declaration, undefined, 'this call needs inference')
        assert.equal(context.parameters.callDeclarationAt?.(call), consume, 'a wrapper dropped the solved callee identity')
        assert.deepEqual(context.parameters.callTargetsAt?.(call), [consume])
        const flow = indexValueFlow(
          context.checker,
          [forward.getSourceFile()],
          wholeProgram,
          (expression) => context.parameters.typeAt(expression),
          context.parameters.callDeclarationAt,
          context.parameters.callTargetsAt
        )
        assert.ok(
          flow
            .writesToDeclaration(consume.parameters[0]!)
            .some((write) => write.edge === 'call-argument' && write.value === call.arguments[0]),
          'the inferred call must contribute its actual argument to the shared write inventory'
        )
        throw observed
      }
    })
  }
  assert.throws(
    () =>
      compile({
        rootFileNames: [entry],
        projectFileName: null,
        javaScriptSources: true,
        sourceOverlay: new Map([[entry, source]]),
        plugins: [observer]
      }),
    (error) => error === observed
  )
})

test('deferred exact entry recovery runs and reconverges before publishing the census', () => {
  const file = ts.createSourceFile('phased.ts', 'function target() {} target()', ts.ScriptTarget.ES2022, true)
  const target = file.statements[0] as ts.FunctionDeclaration
  const caller = (file.statements[1] as ts.ExpressionStatement).expression as ts.CallExpression
  const phases: (string | undefined)[] = []
  const settled = settleBindingCensus(
    (upstream, phase) => {
      phases.push(phase)
      upstream?.callTargetsAt?.(caller)
      return {
        parameters: { ...emptyParameterBindingCensus, callTargetsAt: () => (phase === 'exact' ? [target] : null) },
        facts: phase
      }
    },
    8,
    true
  )
  assert.deepEqual(phases, ['lexical', 'lexical', 'exact', 'exact'])
  assert.equal(settled.round, 4)
  assert.equal(settled.facts, 'exact')
  assert.deepEqual(settled.parameters.callTargetsAt?.(caller), [target])
})

test('convergence observes changes to executable targets with an unchanged static signature', () => {
  const file = ts.createSourceFile('target-origins.ts', 'function first() {} function second() {} first()', ts.ScriptTarget.ES2022, true)
  const first = file.statements[0] as ts.FunctionDeclaration
  const second = file.statements[1] as ts.FunctionDeclaration
  const call = (file.statements[2] as ts.ExpressionStatement).expression as ts.CallExpression
  let rounds = 0
  const settled = settleBindingCensus((upstream) => {
    rounds++
    upstream?.callTargetsAt?.(call)
    const targets = rounds === 1 ? [first] : [first, second]
    return {
      parameters: { ...emptyParameterBindingCensus, callDeclarationAt: () => first, callTargetsAt: () => targets },
      facts: targets
    }
  })
  assert.equal(settled.round, 3)
  assert.deepEqual(settled.facts, [first, second])
})
