import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { attachSourceNativeGlobals } from '../host-declaration-provenance.js'
import { attachDeferredIntrinsicProtocolLedger, createDeferredIntrinsicProtocolLedger } from './deferred-intrinsic-protocols.js'
import { indexValueFlow } from './flow/value-flow.js'
import { censusParameterBindings } from './parameter-bindings.js'
import { wholeProgram } from './reachability.js'

const infer = (body: string, calls = 'wrap(-0.25); wrap(1.25);', parameter = 't', module = true, sourceProofs = false) => {
  const entry = resolve('test/fixtures/parameter-write-evidence.js')
  const source = `${module ? 'export {};' : ''} function wrap(${parameter}) { ${body} } ${calls}`
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, types: [] }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === resolve(entry) ? ts.createSourceFile(name, source, version, true, ts.ScriptKind.JS) : original(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const file = program.getSourceFile(entry)!
  const checker = program.getTypeChecker()
  const flow = sourceProofs ? indexValueFlow(checker, [file], wholeProgram) : undefined
  if (flow) attachDeferredIntrinsicProtocolLedger(flow, createDeferredIntrinsicProtocolLedger())
  const census = censusParameterBindings(checker, [file], wholeProgram, undefined, undefined, flow)
  const declaration = file.statements.find(ts.isFunctionDeclaration)!.parameters[0]!
  const type = census.typeAt(declaration) ?? checker.getTypeAtLocation(declaration)
  return { type: checker.typeToString(type), refusals: census.refusals }
}

const numericWrap = 'if (t < 0) t += 1; if (t > 1) t -= 1; return t;'

test('complete numeric input and every numeric self-update retain the parameter carrier', () => {
  for (const body of [numericWrap, 't += t; return t;', 't = 0.5; t += 1; return t;', 't += 1; t = 0.5; return t;']) {
    const result = infer(body)
    assert.equal(result.type, 'number', JSON.stringify({ body, result }))
    assert.equal(
      result.refusals.some((refusal) => refusal.reason === 'parameter-reassigned'),
      false
    )
  }
})

test('numeric self-update proof cannot erase string or opaque incoming alternatives', () => {
  for (const calls of [
    "wrap('0.5'); wrap(0.5);",
    'wrap(globalThis.unknownValue); wrap(0.5);',
    'globalThis.unknownConsumer(wrap); wrap(0.5);',
    'wrap(); wrap(0.5);',
    'wrap(1n);'
  ])
    assert.notEqual(infer(numericWrap, calls).type, 'number', calls)
})

test('all body writes and both addition operands must preserve the numeric invariant', () => {
  for (const body of [
    "t = 'text'; t += 1; return t;",
    "t += 1; t = 'text'; return t;",
    "t += 'text'; return t;",
    't = globalThis.unknownValue; t += 1; return t;',
    't += globalThis.unknownValue; return t;',
    'function replace() { t = globalThis.unknownValue; } replace(); t += 1; return t;'
  ])
    assert.notEqual(infer(body).type, 'number', body)
})

test('an omitted unknown default cannot borrow another numeric caller as a seed', () => {
  assert.notEqual(infer(numericWrap, 'wrap(); wrap(0.5);', 't = globalThis.unknownValue').type, 'number')
})

test('mapped arguments writes cannot borrow a numeric parameter invariant', () => {
  assert.notEqual(infer("arguments[0] = 'text'; t += 1; return t;", 'wrap(0.5);', 't', false).type, 'number')
})

test('a sealed typeof branch excludes a lazy parameter write only when no callable reaches it', () => {
  const body = `
    if ('function' === typeof t) {
      const initialize = t;
      t = initialize();
      if (Math.random()) initialize();
    }
    return t;
  `
  const eager = infer(body, 'wrap(0.5); wrap(1.25);', 't', true, true)
  assert.equal(eager.type, 'number', JSON.stringify(eager))
  for (const calls of ['wrap(0.5); wrap(() => ({state: 1}));', 'wrap(0.5); globalThis.consume(wrap);']) {
    assert.notEqual(infer(body, calls, 't', true, true).type, 'number', calls)
  }
})

test('a private own-slot store binds its payload from every complete entry, including stack reads', () => {
  const inferPayload = (extra: string, slot = 'current: null') => {
    const entry = resolve('test/fixtures/parameter-write-evidence.js')
    const ambient = resolve('test/fixtures/parameter-write-native.d.ts')
    const sources = new Map([
      [
        entry,
        `export {};
        const holder = {${slot}}, other = { current: 0 }, stack = [];
        let index = 0, value;
        function State() { this.tag = 1 }
        function put(target, payload) { stack[index++] = target.current; target.current = payload }
        function enter(receiver) {
          if (Math.random()) value = receiver.tagName;
          else value = stack[index];
          put(holder, value);
        }
        enter(nativeRoot.make());
        put(other, new State());
        put(holder, 1);
        ${extra}`
      ],
      [
        ambient,
        `interface NativeNode { readonly tagName: string }
        interface NativeRoot {
          /** @gea-host-fresh-ordinary-result */
          make(): NativeNode;
        }
        declare const nativeRoot: NativeRoot;`
      ]
    ])
    const options: ts.CompilerOptions = { strict: true, target: ts.ScriptTarget.ES2022, allowJs: true, types: [] }
    const host = ts.createCompilerHost(options)
    const original = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) => {
      const contents = sources.get(name)
      return contents === undefined ? original(name, version, ...rest) : ts.createSourceFile(name, contents, version, true)
    }
    const program = ts.createProgram([entry, ambient], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    attachDeferredIntrinsicProtocolLedger(flow, createDeferredIntrinsicProtocolLedger())
    attachSourceNativeGlobals(
      flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: ambient,
            initiallyClosedPropertySurface: true,
            sourceOwnsPropertySidecar: true,
            resultsInitiallyClosedPropertySurface: ['make'],
            resultProperties: { make: { tagName: 'string' } }
          }
        ]
      ])
    )
    const put = file.statements.find(
      (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name?.text === 'put'
    )!
    const census = censusParameterBindings(checker, [file], wholeProgram, undefined, undefined, flow)
    const payload = census.typeAt(put.parameters[1]!)
    return payload && (payload.isUnion() ? payload.types : [payload]).map((type) => checker.typeToString(type)).sort()
  }
  assert.deepEqual(inferPayload(''), ['0', '1', 'State', 'null', 'string', 'undefined'])
  assert.equal(inferPayload('put(holder, globalThis.opaque);'), null)
  assert.equal(inferPayload('globalThis.opaqueConsumer(put);'), null)
  assert.equal(inferPayload('', 'get current() { return null }'), null)
})

test('a paired own-slot payload relay retains the source class of its immutable formal', () => {
  const calls = `
    var cursor = { current: null }, stack = [], index = 0;
    function Fiber() { this.type = 'div'; this.memoizedState = null; }
    function put(target, payload) { target.current = payload; }
    function stage(fiber) {
      stack[index++] = fiber;
      if (stack[index - 1]) wrap(stack[index - 1]);
    }
    stage(new Fiber());
  `
  const body = 'if (t) { put(cursor, t); console.log(t.type); }'
  assert.equal(infer(body, calls, 't', true, true).type, 'Fiber')
  const rebound = body + ' t = 2; put(cursor, t);'
  assert.equal(infer(rebound, calls, 't', true, true).type, 'Fiber | 2')
  const lateOnly = 't = 2; put(cursor, t);'
  assert.notEqual(infer(lateOnly, calls, 't', true, true).type, 'Fiber | 2')
  for (const writes of ['wrap(globalThis.opaque);', 'globalThis.opaqueConsumer(wrap);'])
    assert.notEqual(infer(body, calls + writes, 't', true, true).type, 'Fiber', writes)
  assert.notEqual(infer('t = globalThis.opaque; ' + body, calls, 't', true, true).type, 'Fiber')
})

test('a returned own data field retains the exact class entry of its immutable formal', () => {
  const calls = `
    var stack = [], index = 0;
    function Fiber() { this.tag = 5; }
    function stage(fiber) {
      stack[index++] = fiber;
      if (stack[index - 1]) console.log(wrap(stack[index - 1]).instance);
    }
    stage(new Fiber());
  `
  const body = 'return { instance: t, listener: null };'
  assert.equal(infer(body, calls, 't', true, true).type, 'Fiber')
  assert.notEqual(infer(body, calls + 'wrap(globalThis.opaque);', 't', true, true).type, 'Fiber')
  assert.notEqual(infer(body, calls + 'globalThis.opaqueConsumer(wrap);', 't', true, true).type, 'Fiber')
  assert.notEqual(infer('return { instance: t, ...globalThis.fields };', calls, 't', true, true).type, 'Fiber')
})
