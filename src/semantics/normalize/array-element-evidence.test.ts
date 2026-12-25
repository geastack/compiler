import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { compile } from '../../compiler.js'
import { censusCollectionBindings, emptyCollectionBindingCensus } from './collection-bindings.js'
import { arrayTypeWithElement } from './derived-expression-type.js'
import { closedArrayStorageFamilyOf } from './flow/callable-reach.js'
import { lexicalNumberKeyCannotName, receiverIsSeparateLiteral } from './flow/array-element-continuation.js'
import { attachSourceCommonJsExportIdentities } from './flow/source-commonjs-exports.js'
import { valueLeavesOf } from './flow/value-provenance.js'
import { sourceValueSessionOf } from './flow/source-value-session.js'
import { lexicalNullableArrayRestoreRoots } from './flow/nullable-array-snapshot.js'

import { indexValueFlow } from './flow/value-flow.js'
import { censusReachability, wholeProgram } from './reachability.js'
import { attachDeferredIntrinsicProtocolLedger, createDeferredIntrinsicProtocolLedger } from './deferred-intrinsic-protocols.js'
import { emptyParameterBindingCensus } from './parameter-bindings.js'
import { keySetTouches } from './host-mutation-keys.js'

/**
 * `collectArrayLiterals`/`collectConstructions` (`collection-bindings.ts`)
 * used to walk every class member's body unconditionally, with no
 * `reachable.memberIsPruned` guard -- unlike `flow/value-flow.ts`'s own
 * `visit`, which has carried that exact guard since normalization started
 * excluding dead members from write evidence ("excluded bodies cannot
 * contribute callers or writes to the live program's typing evidence").
 *
 * The mismatch turned a class method reachability correctly marks dead into a
 * GUARANTEED `array:no-writes` refusal for every empty-array literal inside
 * it: this module still collected the literal as a live candidate needing
 * evidence, while `flow` -- the one place this module reads evidence from --
 * had already, correctly, recorded zero writes for a body that never runs.
 *
 * MEASURED on a large JS library: this was nearly all of the
 * `array:no-writes` and `array:element-unresolved` refusals feeding the
 * `array-element` boxed-carrier position -- unused static factories,
 * serializers and clone methods, internal helpers, and unused branches of
 * base classes nothing instantiates.
 */

const programFor = (fileName: string): { readonly checker: ts.TypeChecker; readonly file: ts.SourceFile } => {
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, checkJs: true, strict: true }
  const program = ts.createProgram([fileName], options)
  return { checker: program.getTypeChecker(), file: program.getSourceFile(fileName)! }
}

/** The one empty array literal in a fixture, by the identifier name it is declared with. */
const findEmptyArrayLiteral = (file: ts.SourceFile, name: string): ts.ArrayLiteralExpression => {
  let found: ts.ArrayLiteralExpression | undefined
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      node.initializer &&
      ts.isArrayLiteralExpression(node.initializer) &&
      node.initializer.elements.length === 0
    ) {
      found = node.initializer
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  assert.ok(found, `no empty array literal named \`${name}\` in ${file.fileName}`)
  return found!
}

test('a prefixed record store preserves the shared array element inferred from its callers', () => {
  const file = resolve('test/fixtures/array-element-untyped-formal.js')
  const compileRegistration = (mutation = '', key = "'onClick'") => {
    const source = `// @ts-nocheck
      export {};
      const seen = new Set(), mapping = {};
      function direct(name, deps) {
        mapping[name] = deps;
        ${mutation}
        for (let i = 0; i < deps.length; i++) seen.add(deps[i]);
      }
      function both(name, deps) { direct(name, deps); direct(name + 'Capture', deps); }
      function simple(event, name) { both(name, [event]); }
      simple('click', 'onClick');
      simple('focusin', 'on:' + Math.random());
      both('onChange', ['change', 'input']);
      console.log(seen.size, mapping.hasOwnProperty(${key}));
    `
    return compile({ rootFileNames: [file], projectFileName: null, sourceOverlay: new Map([[file, source]]) })
  }
  const closed = compileRegistration()
  assert.ok(closed.source, JSON.stringify(closed.refusals))
  const computedString = compileRegistration('', "'on' + Math.random()")
  assert.ok(computedString.source, JSON.stringify(computedString.refusals))
  const observableCoercion = compileRegistration(
    '',
    "{ toString() { Object.defineProperty(mapping, 'onClick', { get() { return null } }); return 'onClick' } }"
  )
  // The key's coercion installs an accessor, which no dictionary lowering can run.
  assert.equal(observableCoercion.source, null)
  assert.ok(observableCoercion.refusals.some((refusal) => refusal.key.includes('ObjectConstructor.defineProperty')))
  // A fresh array argument is rebuilt once at the formal's element, so a callee
  // that opens that element no longer refuses the literals its callers pass.
  const open = compileRegistration(`deps[0] = JSON.parse('"unknown"');`)
  assert.ok(open.source, JSON.stringify(open.refusals))
})

test('a dense array family bounded by its own length does not rely on inherited keys', () => {
  const project = (before = '', bound = 'items.length', literal = '["entry"]', inheritedKey = 'push', inside = 'void items[i];') => {
    const entry = resolve('test/fixtures/array-element-untyped-formal.js')
    const source = `export {};
      function read(items) {
        ${before}
        for (let i = 0; i < ${bound}; i++) { ${inside} }
      }
      function relay(items) { read(items); }
      relay(${literal}); relay("one two".split(" "));
    `
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, strict: true, types: [] }
    const host = ts.createCompilerHost(options)
    const read = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry ? ts.createSourceFile(name, source, version, true, ts.ScriptKind.JS) : read(name, version, ...rest)
    const program = ts.createProgram([entry], options, host)
    const checker = program.getTypeChecker()
    const file = program.getSourceFile(entry)!
    const flow = indexValueFlow(checker, [file], wholeProgram)
    const mutated = { names: new Set([inheritedKey]), numeric: false, every: false }
    const ledger = createDeferredIntrinsicProtocolLedger(
      (requirement) => requirement.intrinsic !== 'Array' || !keySetTouches(mutated, requirement.prototypeKeys ?? 'all')
    )
    attachDeferredIntrinsicProtocolLedger(flow, ledger)
    const name = file.statements.find(ts.isFunctionDeclaration)!.parameters[0]!.name
    assert.ok(ts.isIdentifier(name))
    return ledger.capture(() => closedArrayStorageFamilyOf(checker, flow, name))
  }
  for (const inheritedKey of ['push', '0']) {
    const dense = project('', undefined, undefined, inheritedKey)
    assert.ok(dense.value)
    assert.equal(dense.value.allocations.length, 2)
    assert.ok(dense.requirements.some((requirement) => requirement.intrinsic === 'String'))
    assert.ok(dense.requirements.every((requirement) => requirement.intrinsic !== 'Array'))
  }
  assert.equal(project('', 'items.length + 1', undefined, '0').value, null)
  assert.equal(project('', undefined, '[,"entry"]', '0').value, null)
  assert.equal(project('items[0] = "written";', undefined, undefined, '0').value, null)
  assert.equal(project('delete items[0];', undefined, undefined, '0').value, null)
  assert.equal(project('items.length = 5;', undefined, undefined, '0').value, null)
  assert.equal(project('unknown(items);').value, null)
  assert.equal(project('', undefined, undefined, '0', 'items = []; void items[i];').value, null)
})

test('a nonempty inline array and its caller family share the source-proven string element', () => {
  const project = (event: string, annotation = '', writer = '', laterRound = false) => {
    const entry = resolve('test/fixtures/array-element-untyped-formal.js')
    const source = `export {};
      function record(deps) {
        ${writer}
        return deps.length;
      }
      function forward(deps) { return record(deps); }
      ${annotation} function singleton(event) { return forward([event]); }
      singleton(${event});
      forward('x y'.split(' '));
      record(['z']);
    `
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, strict: true, types: [] }
    const host = ts.createCompilerHost(options)
    const read = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry ? ts.createSourceFile(name, source, version, true, ts.ScriptKind.JS) : read(name, version, ...rest)
    const program = ts.createProgram([entry], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    attachDeferredIntrinsicProtocolLedger(flow, createDeferredIntrinsicProtocolLedger())
    const parameters = laterRound
      ? {
          ...emptyParameterBindingCensus,
          typeAt: (node: ts.Node) => (ts.isIdentifier(node) && node.text === 'event' ? checker.getStringType() : null)
        }
      : emptyParameterBindingCensus
    const census = censusCollectionBindings(checker, [file], wholeProgram, parameters, flow)
    const functions = file.statements.filter(ts.isFunctionDeclaration)
    let allocation: ts.ArrayLiteralExpression | undefined
    const visit = (node: ts.Node): void => {
      if (ts.isArrayLiteralExpression(node) && node.getText() === '[event]') allocation = node
      ts.forEachChild(node, visit)
    }
    visit(file)
    assert.ok(allocation)
    assert.equal(checker.typeToString(checker.getTypeAtLocation(allocation)), 'any[]')
    return [
      census.arrayElementAt(allocation),
      ...functions.slice(0, 2).map((body) => census.arrayParameterElementAt(body.parameters[0]!))
    ].map((type) => type && checker.typeToString(type))
  }
  assert.deepEqual(project("'prefix' + Math.random()"), ['string', 'string', 'string'])
  assert.deepEqual(project("'prefix' + Math.random()", '', '', true), ['string', 'string', 'string'])
  assert.deepEqual(project("String(JSON.parse('7'))"), ['string', 'string', 'string'])
  assert.deepEqual(project("JSON.parse('7')"), [null, null, null])
  assert.deepEqual(project('external()'), [null, null, null])
  assert.deepEqual(project("'prefix'", '/** @param {*} event */'), [null, null, null])
  assert.deepEqual(project("'prefix'", '', 'deps[0] = external();'), [null, null, null])
  assert.deepEqual(project("'prefix'", '', 'deps[0] = external();', true), [null, null, null])
})

const elementFromFormalUse = (statements: string, payload = '7', upstreamAny = false, afterAppend = '') => {
  const entry = resolve('test/fixtures/array-element-untyped-formal.js')
  const text = `export {};
    function append(items, value) {
      ${statements}
    }
    function callback() { return 7; }
    const list = [];
    append(list, ${payload});
    ${afterAppend}
  `
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, checkJs: true, strict: true, types: [] }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === entry ? ts.createSourceFile(name, text, version, true) : original(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)!
  const flow = indexValueFlow(checker, [file], wholeProgram)
  attachDeferredIntrinsicProtocolLedger(flow, createDeferredIntrinsicProtocolLedger())
  assert.equal(
    flow.allWrites.some((write) => write.edge === 'array-append'),
    false
  )
  const parameters = upstreamAny ? { ...emptyParameterBindingCensus, typeAt: () => checker.getAnyType() } : undefined
  const census = censusCollectionBindings(checker, [file], wholeProgram, parameters, flow)
  const list = findEmptyArrayLiteral(file, 'list')
  return { type: census.arrayElementAt(list), refusal: census.arrayRefusalOf(list) }
}

test('an untyped formal contributes a write to its actual array before it is reassigned', () => {
  const { type, refusal } = elementFromFormalUse('items.push(7); items = null;')
  assert.equal(refusal, null)
  assert.ok(type && (type.flags & ts.TypeFlags.NumberLike) !== 0)
})

test('a recovered append uses the actual payload type when the payload formal is untyped', () => {
  for (const upstreamAny of [false, true]) {
    const { type, refusal } = elementFromFormalUse('items.push(value); items = null;', '7', upstreamAny)
    assert.equal(refusal, null)
    assert.ok(type && (type.flags & ts.TypeFlags.NumberLike) !== 0)
  }
})

test('a recovered append retains a referenced function declaration as a callable element', () => {
  const { type, refusal } = elementFromFormalUse('items.push(value); items = null;', 'callback')
  assert.equal(refusal, null)
  assert.equal(type?.getCallSignatures().length, 1)
})

test('a recovered append retains undefined from the caller as a stored value', () => {
  const { type, refusal } = elementFromFormalUse('items.push(value); items = null;', 'void 0')
  assert.equal(refusal, null)
  assert.ok(type && (type.flags & ts.TypeFlags.Undefined) !== 0)
})

test('a reset in a nested function uses the inferred array cell layout', () => {
  const check = (annotation: string) => {
    const entry = resolve('test/fixtures/array-element-untyped-formal.js')
    const source = `export {};
      ${annotation} var pending = [];
      /** @param {number} instance */
      function schedule(instance) {
        pending.push({instance});
        function drain() {
          const batch = pending;
          pending = [];
          return batch.length;
        }
        return drain();
      }
      schedule(7);`
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, strictNullChecks: true, types: [] }
    const host = ts.createCompilerHost(options)
    const read = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry ? ts.createSourceFile(name, source, version, true, ts.ScriptKind.JS) : read(name, version, ...rest)
    const program = ts.createProgram([entry], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    const census = censusCollectionBindings(checker, [file], wholeProgram, emptyParameterBindingCensus, flow)
    const seed = findEmptyArrayLiteral(file, 'pending')
    let reset: ts.ArrayLiteralExpression | undefined
    const visit = (node: ts.Node): void => {
      if (ts.isArrayLiteralExpression(node) && ts.isBinaryExpression(node.parent) && node.parent.left.getText() === 'pending') reset = node
      ts.forEachChild(node, visit)
    }
    visit(file)
    assert.ok(reset)
    assert.equal(checker.typeToString(checker.getContextualType(reset)!), 'any[]')
    return [census.arrayElementAt(seed), census.arrayElementAt(reset)]
  }
  const [seed, reset] = check('')
  assert.ok(seed)
  assert.equal(reset, seed)
  assert.deepEqual(check('/** @type {any[]} */'), [null, null])
})

test('an unchanged callback relay retains the original optional array storage', () => {
  const project = (after = '', extraCall = '') => {
    const entry = resolve('test/fixtures/array-element-untyped-formal.js')
    const source = `export {};
      function append(queue) { queue.push({ marker: 1 }); }
      function consume(queue) { void queue.length; }
      function batch(callback, payload, extra) {
        if (unknown()) return callback(payload, extra);
        try { return callback(payload); } finally { ${after} }
      }
      const queue = [];
      append(queue);
      batch(consume, queue);
      batch(() => 42);
      ${extraCall}
    `
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, strict: true, types: [] }
    const host = ts.createCompilerHost(options)
    const read = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry ? ts.createSourceFile(name, source, version, true, ts.ScriptKind.JS) : read(name, version, ...rest)
    const program = ts.createProgram([entry], options, host)
    const checker = program.getTypeChecker()
    const file = program.getSourceFile(entry)!
    const flow = indexValueFlow(checker, [file], wholeProgram)
    const ledger = createDeferredIntrinsicProtocolLedger()
    attachDeferredIntrinsicProtocolLedger(flow, ledger)
    const family = ledger.capture(() => closedArrayStorageFamilyOf(checker, flow, findEmptyArrayLiteral(file, 'queue'))).value
    const census = censusCollectionBindings(checker, [file], wholeProgram, emptyParameterBindingCensus, flow)
    const [append, consume, batch] = file.statements.filter(ts.isFunctionDeclaration)
    const relay = batch!.parameters[1]!
    return {
      family: family?.unchangedCallbackRelays.get(relay),
      relay: census.initializedArrayStorageForBinding?.(relay),
      writer: census.arrayParameterElementAt(append!.parameters[0]!),
      consumerUsesSameFamily: family?.parameters.includes(consume!.parameters[0]!) === true,
      undefinedType: checker.getUndefinedType()
    }
  }
  const exact = project()
  assert.deepEqual(exact.family, new Set(['undefined']))
  assert.ok(exact.relay)
  assert.equal(exact.relay.absences.length, 1)
  assert.ok(exact.relay.absences[0] === exact.undefinedType, 'omission must keep the original undefined lane')
  assert.ok(exact.relay.element === exact.writer, 'the relay and writer must share their element type')
  assert.ok(exact.consumerUsesSameFamily, 'the callback consumer must belong to the same closed family')
  assert.equal(project('payload = 1; effect(payload);').relay, null)
  assert.equal(project('', "batch(consume, JSON.parse('[]'));").relay, null)
})

test('a closed forwarded queue publishes one element layout through every consumer', () => {
  const check = (extra: string, callback = 'consume') => {
    const entry = resolve('test/fixtures/array-element-untyped-formal.js')
    const source = `export {};
      function append(queue) { queue.push({event: "change", listeners: []}); }
      function consume(queue) { void queue.length; }
      function relay(queue) { consume(queue); }
      function distribute(callback, value, extra) {
        if (nested) return callback(value, extra);
        try { return callback(value); } finally {
          value = { restored: true };
          callback = [];
          effect(value);
          value = 0;
          effect(value);
        }
      }
      function legacy() {
        const legacyQueue = [];
        append(legacyQueue);
        distribute(${callback}, legacyQueue);
        ${extra}
      }
      function modern() {
        distribute(() => {
          const modernQueue = [];
          append(modernQueue);
          ${callback === 'relay' ? 'consume' : 'relay'}(modernQueue);
        });
      }
      legacy(); modern();
    `
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, checkJs: true, strict: true, types: [] }
    const host = ts.createCompilerHost(options)
    const read = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry ? ts.createSourceFile(name, source, version, true, ts.ScriptKind.JS) : read(name, version, ...rest)
    const program = ts.createProgram([entry], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    attachDeferredIntrinsicProtocolLedger(flow, createDeferredIntrinsicProtocolLedger())
    const upstream = { ...emptyParameterBindingCensus, typeAt: () => checker.getAnyType() }
    const census = censusCollectionBindings(checker, [file], wholeProgram, upstream, flow)
    const consumer = file.statements.find(
      (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name?.text === 'consume'
    )
    assert.ok(consumer?.parameters[0])
    const wrapper = file.statements.find(
      (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name?.text === 'distribute'
    )
    assert.ok(wrapper?.parameters[1])
    assert.equal(census.arrayParameterElementAt(wrapper.parameters[1]), null)
    return {
      legacy: census.arrayElementAt(findEmptyArrayLiteral(file, 'legacyQueue')),
      modern: census.arrayElementAt(findEmptyArrayLiteral(file, 'modernQueue')),
      formal: census.arrayParameterElementAt(consumer.parameters[0])
    }
  }
  const closed = check('')
  assert.ok(closed.formal)
  assert.equal(closed.formal, closed.legacy)
  assert.equal(closed.formal, closed.modern)
  const relayed = check('', 'relay')
  assert.ok(relayed.formal)
  assert.equal(relayed.formal, relayed.legacy)
  assert.equal(relayed.formal, relayed.modern)
  assert.equal(check('publish(legacyQueue);').formal, null)
  assert.equal(check('consume(supplyUnknown());').formal, null)
})

test('callback relays pair each queue with the callback supplied in the same frame', () => {
  const check = (before: string, callback: string) => {
    const entry = resolve('test/fixtures/array-element-untyped-formal.js')
    const source = `export {};
      function dispatch(callback, value, flag) {
        ${before}
        if (flag) return callback(value, flag);
        try { return callback(value, flag); } finally { void flag; }
      }
      function append(queue, flag) { queue.push({event: "change", listeners: []}); }
      function scalar(value, flag) { return value.length + flag; }
      function main() {
        const queue = [];
        dispatch(${callback}, queue, 0);
        dispatch(scalar, "unrelated", 1);
      }
      main();
    `
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, checkJs: true, strict: true, types: [] }
    const host = ts.createCompilerHost(options)
    const read = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry ? ts.createSourceFile(name, source, version, true, ts.ScriptKind.JS) : read(name, version, ...rest)
    const program = ts.createProgram([entry], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    const ledger = createDeferredIntrinsicProtocolLedger()
    attachDeferredIntrinsicProtocolLedger(flow, ledger)
    return ledger.capture(() => closedArrayStorageFamilyOf(checker, flow, findEmptyArrayLiteral(file, 'queue'))).value
  }
  assert.deepEqual(
    check('', 'append')?.values.map((value) => value.getText()),
    ['{event: "change", listeners: []}']
  )
  assert.equal(check('callback = unknown;', 'append'), null)
  assert.equal(check('eval("callback = unknown");', 'append'), null)
  assert.equal(check('', 'unknown'), null)
})

test('a recovered append with no normal payload contributes no array element', () => {
  const { type, refusal } = elementFromFormalUse('items.push(7); items.push((() => { throw new Error("stop"); })());')
  assert.equal(refusal, null)
  assert.ok(type && (type.flags & ts.TypeFlags.NumberLike) !== 0)
})

test('a single-allocation Array inventory refuses a shared direct formal linked to two literal arrays', () => {
  const check = (second: string) => {
    const entry = resolve('test/fixtures/array-element-untyped-formal.js')
    const text = `export {};
      function put(queue) { queue.push(void 0); }
      const first = [];
      const alias = first;
      put(alias);
      ${second}
    `
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, checkJs: true, strict: true, types: [] }
    const host = ts.createCompilerHost(options)
    const read = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry ? ts.createSourceFile(name, text, version, true, ts.ScriptKind.JS) : read(name, version, ...rest)
    const program = ts.createProgram([entry], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    const ledger = createDeferredIntrinsicProtocolLedger()
    attachDeferredIntrinsicProtocolLedger(flow, ledger)
    const literal = findEmptyArrayLiteral(file, 'first')
    return {
      single: ledger.capture(() => closedArrayStorageFamilyOf(checker, flow, literal, 'single-allocation')).value,
      full: ledger.capture(() => closedArrayStorageFamilyOf(checker, flow, literal)).value
    }
  }
  const shared = check('const second = []; put(second);')
  assert.equal(shared.single, null)
  assert.equal(shared.full?.allocations.length, 2)
  const separate = check('const unused = []; put(first);')
  assert.equal(separate.single?.allocations.length, 1)
  assert.deepEqual(separate.single?.values, separate.full?.values)
})

test('a shifted Array length cursor cannot name an unrelated field', () => {
  const check = (actual: string, write = 'index = parentIndex') => {
    const entry = resolve('test/fixtures/array-element-untyped-formal.js')
    const text = `export {};
      function put(queue) {
        var index = queue.length;
        for (; 0 < index; ) {
          var parentIndex = (index - 1) >>> 1;
          queue[index] = parentIndex;
          ${write};
        }
      }
      const initialized = [];
      put(initialized);
      ${actual}
    `
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, checkJs: true, strict: true, types: [] }
    const host = ts.createCompilerHost(options)
    const read = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry ? ts.createSourceFile(name, text, version, true, ts.ScriptKind.JS) : read(name, version, ...rest)
    const program = ts.createProgram([entry], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    const ledger = createDeferredIntrinsicProtocolLedger()
    attachDeferredIntrinsicProtocolLedger(flow, ledger)
    let key: ts.Expression | undefined
    const visit = (node: ts.Node): void => {
      if (ts.isElementAccessExpression(node)) key = node.argumentExpression
      ts.forEachChild(node, visit)
    }
    visit(file)
    assert.ok(key)
    return ['listeners', 'NaN', 'Infinity', '-1', '0'].map(
      (name) => ledger.capture(() => lexicalNumberKeyCannotName(checker, flow, key!, name)).value
    )
  }
  assert.deepEqual(check('put([]);'), [true, false, false, false, false])
  assert.deepEqual(check('put({ length: "listeners" });'), [false, false, false, false, false])
  assert.deepEqual(check('put([]);', 'index = "listeners"'), [false, false, false, false, false])
})

test('a stable literal cache is separate from a constructed field family', () => {
  const check = (following: string, commonJsScope = true) => {
    const entry = resolve('test/fixtures/array-element-untyped-formal.js')
    const text = `'use strict';
      var cache = {};
      function record(key, value) { cache[key] = value; }
      exports.record = record;
      ${following}
    `
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, checkJs: true, strict: true, types: [] }
    const host = ts.createCompilerHost(options)
    const read = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry ? ts.createSourceFile(name, text, version, true, ts.ScriptKind.JS) : read(name, version, ...rest)
    const program = ts.createProgram([entry], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    if (commonJsScope) attachSourceCommonJsExportIdentities(flow, { scopes: new Set([file]), values: new Map(), publications: new Map() })
    const ledger = createDeferredIntrinsicProtocolLedger()
    attachDeferredIntrinsicProtocolLedger(flow, ledger)
    let receiver: ts.Expression | undefined
    const visit = (node: ts.Node): void => {
      if (ts.isElementAccessExpression(node)) receiver = node.expression
      ts.forEachChild(node, visit)
    }
    visit(file)
    assert.ok(receiver)
    return ledger.capture(() => receiverIsSeparateLiteral(checker, flow, receiver!)).value
  }
  assert.equal(check('record("listeners", true);'), true)
  assert.equal(check('class Owner {} cache = new Owner(); record("listeners", true);'), false)
  assert.equal(check('eval("cache = unrelated"); record("listeners", true);'), false)
  assert.equal(check('record("listeners", true);', false), false)
})

test('receiver provenance follows a completed formal overwrite before querying callers', () => {
  const check = (body: string) => {
    const entry = resolve('test/fixtures/array-element-untyped-formal.js')
    const text = `export {}; function observe(receiver, flag) { ${body} }`
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, checkJs: true, strict: true, types: [] }
    const host = ts.createCompilerHost(options)
    const read = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry ? ts.createSourceFile(name, text, version, true, ts.ScriptKind.JS) : read(name, version, ...rest)
    const program = ts.createProgram([entry], options, host)
    const file = program.getSourceFile(entry)!
    const flow = indexValueFlow(program.getTypeChecker(), [file], wholeProgram)
    let receiver: ts.Expression | undefined
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'held') receiver = node.expression
      ts.forEachChild(node, visit)
    }
    visit(file)
    assert.ok(receiver)
    let callerQueries = 0
    const leaves = valueLeavesOf(flow, receiver, {
      parameterValuesOf: () => (callerQueries++, null),
      bindingValuesOf: () => null
    })
    return { leaves: leaves?.map((value) => value.getText()) ?? null, callerQueries }
  }
  assert.deepEqual(check('return (receiver = fresh(), receiver.held);'), { leaves: ['fresh()'], callerQueries: 0 })
  assert.deepEqual(check('receiver = current(); return receiver.held;'), { leaves: ['current()'], callerQueries: 0 })
  assert.deepEqual(check('receiver = current(); if (flag) receiver = other(); return receiver.held;'), { leaves: null, callerQueries: 1 })
  assert.deepEqual(check('receiver = current(); eval("receiver = other()"); return receiver.held;'), { leaves: null, callerQueries: 1 })
})

test('a first census recovers an erased append on a nullable array cell', () => {
  const entry = resolve('test/fixtures/array-element-untyped-formal.js')
  const check = (beforePush = '', overridePush = false, returned = 'saved', applyRestore = '', applySource = 'pending') => {
    const text = `// @ts-nocheck
      export {};
      let pending = null;
      function take() { const saved = pending; pending = null; return ${returned}; }
      function append() {
        if (pending === null) pending = [];
        ${beforePush}
        pending.push(7);
      }
      ${
        applyRestore
          ? `function run() {
        append();
        let old = 'prior name';
        console.log(old);
        old = take();
        append();
        if (old !== null) {
          ${applyRestore}
          old.push.apply(old, ${applySource});
          pending = old;
          for (let index = 0; index < old.length; index += 3) console.log(old[index], old[index + 1]);
        }
      } run();`
          : `append();
      const old = take();
      append();
      if (old !== null) pending = old;
      console.log(take()?.length);`
      }
    `
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, checkJs: true, strict: true, types: [] }
    const host = ts.createCompilerHost(options)
    const read = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry ? ts.createSourceFile(name, text, version, true, ts.ScriptKind.JS) : read(name, version, ...rest)
    const program = ts.createProgram([entry], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    const ledger = createDeferredIntrinsicProtocolLedger(
      (requirement) =>
        !overridePush ||
        requirement.intrinsic !== 'Array' ||
        (requirement.prototypeKeys !== undefined && !requirement.prototypeKeys.names?.includes('push'))
    )
    attachDeferredIntrinsicProtocolLedger(flow, ledger)
    assert.equal(
      flow.allWrites.some((write) => write.edge === 'array-append' && write.value?.getText() === '7'),
      false
    )
    const seed = flow.allWrites.find((write) => write.value && ts.isArrayLiteralExpression(write.value))?.value
    assert.ok(seed && ts.isArrayLiteralExpression(seed))
    const push = flow.calls.find(({ call }) => ts.isCallExpression(call) && call.expression.getText() === 'pending.push')?.call
    assert.ok(
      push && ts.isCallExpression(push) && ts.isPropertyAccessExpression(push.expression) && ts.isIdentifier(push.expression.expression)
    )
    const receiver = push.expression.expression
    const binding = flow.targetOf(receiver)?.declaration
    assert.ok(binding && ts.isVariableDeclaration(binding))
    const lexicalRoots = lexicalNullableArrayRestoreRoots(checker, flow, receiver)
    const census = censusCollectionBindings(checker, [file], wholeProgram, emptyParameterBindingCensus, flow)
    const element = census.arrayElementAt(seed)
    const lexical = lexicalRoots?.includes(seed) ?? false
    if (!applyRestore) return { element, lexical }
    const session = sourceValueSessionOf(checker, flow)
    const effect = ledger.capture(() => session.stockArrayOperationEffectOf(push))
    const writers = ledger.capture(() => session.restoredArrayStorageWriterSourcesOf(seed))
    return {
      element,
      lexical,
      effect: effect.value,
      requirements: effect.requirements.map(({ intrinsic }) => intrinsic),
      writers: writers.value?.map((value) => (ts.isVoidExpression(value) ? 'undefined' : value.getText())).sort() ?? null,
      writerRequirements: writers.requirements.map(({ intrinsic }) => intrinsic)
    }
  }
  const { element, lexical } = check()
  assert.equal(lexical, true)
  assert.ok((element?.isUnion() ? element.types : [element]).some((arm) => ((arm?.flags ?? 0) & ts.TypeFlags.NumberLike) !== 0))
  const { element: twoAliases } = check("const also = pending; if (also !== null) also.push('extra');")
  assert.ok(twoAliases?.isUnion() && twoAliases.types.some((arm) => (arm.flags & ts.TypeFlags.StringLike) !== 0))
  assert.deepEqual(check('if (Math.random() > 0.5) pending = { push() {} };'), { element: null, lexical: false })
  assert.equal(check('', false, '[]').lexical, false)
  const applied = check('', false, 'saved', 'old.push(9);')
  assert.equal(applied.effect, true)
  assert.ok(applied.requirements?.includes('Array') && applied.requirements.includes('Function'))
  assert.deepEqual(applied.writers, ['7', '9', 'undefined'])
  assert.ok(applied.writerRequirements?.includes('Array') && applied.writerRequirements.includes('Function'))
  assert.equal(check('', false, 'saved', 'let copy = pending; if (Math.random() > 0.5) copy = ["foreign"];', 'copy').writers, null)
  assert.equal(check('', false, 'saved', 'escape(old);').effect, false)
  assert.equal(check('', false, 'saved', "Object.defineProperty(old, 'push', { value: escape });").effect, false)
  assert.deepEqual(check('Array.prototype.push = function () { return 0; };', true), { element: null, lexical: true })
})

test('a later census keeps an undefined-only array layout after recovering a previously erased append', () => {
  const entry = resolve('test/fixtures/array-element-untyped-formal.js')
  const text = `export {};
    let queue = null;
    function allocate() { queue = []; }
    function abrupt() { throw 9; }
    function append() { var alias = queue; if (alias !== null) alias.push(abrupt()); }
    function inspect(items) { return items === null ? 0 : items.length; }
    allocate();
    try { append(); } catch {}
    console.log(inspect(queue));
  `
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, checkJs: true, strict: true, types: [] }
  const host = ts.createCompilerHost(options)
  const read = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === entry ? ts.createSourceFile(name, text, version, true, ts.ScriptKind.JS) : read(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const file = program.getSourceFile(entry)!
  const checker = program.getTypeChecker()
  const functionNamed = (name: string) =>
    file.statements.find(
      (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name?.text === name
    )!
  const param = functionNamed('inspect').parameters[0]!
  const local = functionNamed('append').body!.statements[0] as ts.VariableStatement
  const alias = local.declarationList.declarations[0]!
  const firstFlow = indexValueFlow(checker, [file], wholeProgram)
  attachDeferredIntrinsicProtocolLedger(firstFlow, createDeferredIntrinsicProtocolLedger())
  const first = censusCollectionBindings(checker, [file], wholeProgram, emptyParameterBindingCensus, firstFlow)
  const firstLayout = first.initializedArrayStorageForBinding?.(alias)
  assert.ok(firstLayout)
  assert.equal(firstLayout.element, checker.getUndefinedType())
  assert.equal(
    firstFlow.allWrites.some((write) => write.edge === 'array-append'),
    false
  )

  // Reindex using the first round's actual carrier at the guarded append.
  const actualArray = arrayTypeWithElement(checker, firstLayout.element)
  assert.ok(actualArray)
  const nextFlow = indexValueFlow(checker, [file], wholeProgram, (expression) =>
    ts.isIdentifier(expression) && firstFlow.targetOf(expression)?.declaration === alias ? actualArray : null
  )
  attachDeferredIntrinsicProtocolLedger(nextFlow, createDeferredIntrinsicProtocolLedger())
  assert.equal(
    nextFlow.allWrites.some((write) => write.edge === 'array-append' && write.value?.getText() === 'abrupt()'),
    true
  )
  const next = censusCollectionBindings(checker, [file], wholeProgram, emptyParameterBindingCensus, nextFlow)
  const nextLayout = next.initializedArrayStorageForBinding?.(param)
  assert.equal(nextLayout?.element, checker.getUndefinedType())
  assert.deepEqual(nextLayout?.absences, [checker.getNullType()])
})

test('a field-backed entry leaves ordinary Array element inference available', () => {
  const { type, refusal } = elementFromFormalUse('items.push(7);', '7', false, 'const holder = { current: list }; append(holder.current);')
  assert.equal(refusal, null)
  assert.ok(type && (type.flags & ts.TypeFlags.NumberLike) !== 0)
})

test('Array writer projection preserves indexed and intrinsic-method writebacks without admitting open payloads', () => {
  for (const payload of ['items[0]', 'items.pop()', 'items.shift()', 'items.at(0)']) {
    const { type, refusal } = elementFromFormalUse(`const recovered = ${payload}; items.push(7); items.push(recovered);`)
    assert.equal(refusal, null)
    assert.ok(type?.isUnion())
    assert.ok(type.types.some((arm) => (arm.flags & ts.TypeFlags.NumberLike) !== 0))
    assert.ok(type.types.some((arm) => (arm.flags & ts.TypeFlags.Undefined) !== 0))
  }
  const { type, refusal } = elementFromFormalUse(
    'const recovered = value.token; items.push(7); items.push(recovered);',
    "JSON.parse('null')"
  )
  assert.equal(type, null)
  assert.equal(refusal, 'array:element-unresolved')
})

test('callback relays carry an optional record array through both wrapper entry paths', () => {
  const entry = resolve('test/fixtures/array-element-untyped-formal.js')
  const source = `// @ts-nocheck
    export {};
    let inside = false, saved = null, rest = null;
    function append(queue) { queue.push({ marker: 1 }); }
    function consume(queue) { for (let i = 0; i < queue.length; i++) console.log(queue[i].marker); }
    function clear() { console.log('clear'); }
    function restore(item) { console.log(item.id); }
    function batch(callback, payload, extra) {
      if (inside) return callback(payload, extra);
      inside = true;
      try { var result = callback(payload); return result; } finally {
        if ((inside = false, saved !== null || rest !== null))
          if ((clear(), saved && (payload = saved, callback = rest, rest = saved = null, restore(payload), callback)))
            for (payload = 0; payload < callback.length; payload++) restore(callback[payload]);
      }
    }
    function dispatch() { const queue = []; append(queue); batch(consume, queue); }
    saved = { id: 1 };
    rest = [{ id: 2 }];
    dispatch();
    batch(() => { const queue = []; append(queue); consume(queue); });
  `
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    includeIr: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(result.source, JSON.stringify(result.refusals))
  const wrapper = result.irBodies?.find((body) => body.functionName === 'batch')
  assert.ok(wrapper)
  const relayReads = [...wrapper.blocks.values()].flatMap((block) =>
    block.operations.filter(
      (operation) =>
        operation.kind === 'binding-read' &&
        operation.result.representation.kind === 'optional' &&
        operation.result.representation.absence === 'undefined' &&
        operation.result.representation.payload.kind === 'array-object' &&
        operation.result.representation.payload.element.kind === 'record'
    )
  )
  assert.equal(relayReads.length, 2)
})

test('a sealed numeric loop keeps its length read after all possible appends complete abruptly', () => {
  const entry = resolve('test/fixtures/array-element-untyped-formal.js')
  const build = (store: string) =>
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
      let shared = null;
      function abrupt() { console.log('ATTEMPTED'); throw 7; }
      function initialize() {
        let alias = shared;
        null === alias && (alias = shared = []);
        try { ${store}; } catch { console.log('CAUGHT'); }
      }
      function inspect(items) {
        for (let i=0; i<items.length; i++) console.log('ITERATED');
      }
      initialize();
      inspect(shared);
      try { inspect(undefined); } catch { console.log('MISSING'); }
    `
        ]
      ])
    })
  const closed = build('alias.push(abrupt())')
  assert.ok(closed.source, JSON.stringify(closed.refusals))
  assert.doesNotMatch(closed.source, /ITERATED/)
  assert.match(closed.source, /ATTEMPTED/)
  assert.match(closed.source, /MISSING/)
  const loop = closed.irBodies?.find((body) => body.functionName === 'inspect')
  assert.ok(loop && [...loop.blocks.values()].some((block) => block.operations.some((operation) => operation.kind === 'get')))
  for (const live of ['alias.push(undefined)', 'alias.length = 1']) {
    const compiled = build(live)
    assert.ok(compiled.source, JSON.stringify(compiled.refusals))
    assert.match(compiled.source, /ITERATED/)
  }
})

test('an append on a rebound formal contributes no write to its original array', () => {
  const { type } = elementFromFormalUse('items = { push() {} }; items.push(7);')
  assert.ok(type === null || (type.flags & ts.TypeFlags.NumberLike) === 0)
})

test('a pruned member is no longer censused as an array:no-writes failure', () => {
  const fileName = resolve('test/fixtures/array-element-evidence-pruned.js')
  const { checker, file } = programFor(fileName)
  const reachable = censusReachability({ checker, files: [file], entries: [file] })

  const clip = file.statements.find((statement) => ts.isClassDeclaration(statement) && statement.name?.text === 'Clip') as
    ts.ClassDeclaration | undefined
  const parseMethod = clip?.members.find((member) => member.name?.getText() === 'parse')
  assert.ok(parseMethod)
  // Sanity: `Clip.parse` really is the dead code this fix is about -- nothing
  // in the fixture ever calls it.
  assert.equal(reachable.memberIsPruned(parseMethod!), true)

  const flow = indexValueFlow(checker, [file], reachable)
  const tracks = findEmptyArrayLiteral(file, 'tracks')
  const census = censusCollectionBindings(checker, [file], reachable, undefined, flow)

  assert.equal(census.arrayElementAt(tracks), null)
  assert.equal(
    census.arrayRefusalOf(tracks),
    null,
    'a literal inside a pruned member must not be a candidate at all, so it must carry no refusal either'
  )
  assert.ok(
    !census.refusals.some((refusal) => refusal.owner.startsWith('tracks (') && refusal.key === 'census:collection:array-no-writes'),
    'a literal inside a pruned member must not be reported as an array:no-writes failure'
  )
})

test('the identical shape in LIVE code still binds the array element type', () => {
  const fileName = resolve('test/fixtures/array-element-evidence-live.js')
  const { checker, file } = programFor(fileName)
  const reachable = censusReachability({ checker, files: [file], entries: [file] })

  const clip = file.statements.find((statement) => ts.isClassDeclaration(statement) && statement.name?.text === 'Clip') as
    ts.ClassDeclaration | undefined
  const parseMethod = clip?.members.find((member) => member.name?.getText() === 'parse')
  assert.ok(parseMethod)
  assert.equal(reachable.memberIsPruned(parseMethod!), false)

  const flow = indexValueFlow(checker, [file], reachable)
  const tracks = findEmptyArrayLiteral(file, 'tracks')
  const census = censusCollectionBindings(checker, [file], reachable, undefined, flow)

  assert.equal(census.arrayRefusalOf(tracks), null)
  const bound = census.arrayElementAt(tracks)
  assert.ok(bound, 'a live `.push` loop of well-typed elements must bind an element type')
  assert.equal(checker.typeToString(bound!), 'Track')
})

test('a genuinely unwritten array in LIVE code still refuses array:no-writes', () => {
  const fileName = resolve('test/fixtures/array-element-evidence-unwritten.js')
  const { checker, file } = programFor(fileName)
  const reachable = censusReachability({ checker, files: [file], entries: [file] })

  const empty = file.statements.find((statement) => ts.isClassDeclaration(statement) && statement.name?.text === 'Empty') as
    ts.ClassDeclaration | undefined
  const buildMethod = empty?.members.find((member) => member.name?.getText() === 'build')
  assert.ok(buildMethod)
  // Sanity: `build` is live (it IS called), so this is not the pruned-member
  // case above -- the refusal below must come from having no evidence at all.
  assert.equal(reachable.memberIsPruned(buildMethod!), false)

  const flow = indexValueFlow(checker, [file], reachable)
  const tracks = findEmptyArrayLiteral(file, 'tracks')
  const census = censusCollectionBindings(checker, [file], reachable, undefined, flow)

  assert.equal(census.arrayElementAt(tracks), null)
  assert.equal(census.arrayRefusalOf(tracks), 'array:no-writes')
  assert.ok(
    census.refusals.some((refusal) => refusal.owner.startsWith('tracks (') && refusal.key === 'census:collection:array-no-writes'),
    'a live cell with no writes anywhere must still refuse array:no-writes'
  )
})

const initializedAliasSources = (text: string) => {
  const entry = resolve('test/fixtures/array-element-untyped-formal.js')
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, checkJs: true, strict: true, types: [] }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === entry ? ts.createSourceFile(name, text, version, true) : original(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const file = program.getSourceFile(entry)!
  const checker = program.getTypeChecker()
  const flow = indexValueFlow(checker, [file], wholeProgram)
  const ledger = createDeferredIntrinsicProtocolLedger()
  attachDeferredIntrinsicProtocolLedger(flow, ledger)
  const session = sourceValueSessionOf(checker, flow)
  const originalValuesOf = session.valuesOf
  const solved: string[] = []
  Object.defineProperty(session, 'valuesOf', {
    value: (expression: ts.Expression) => {
      solved.push(expression.getText())
      return originalValuesOf(expression)
    }
  })
  const owner = file.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((declaration) => declaration.name.getText() === 'alias')!
  const census = censusCollectionBindings(checker, [file], wholeProgram, undefined, flow)
  const storage = census.initializedArrayStorageForBinding?.(owner)
  return { checker, storage, solved, ledger }
}

test('initialized Array aliases preflight closed sources before a full source solve', () => {
  const cases = ['direct', 'cyclic', 'primitive', 'open'] as const
  for (const mode of cases) {
    const text = `export {};
      const record = { value: 7 };
      let left = null, right = null, alias = null;
      left = [record];
      right = [record];
      const forwarded = left;
      ${mode === 'primitive' ? 'alias = foreign();' : ''}
      alias = forwarded;
      alias = right;
      ${mode === 'cyclic' ? 'function repeat() { const old = alias; alias = old; } repeat(); alias = void 0;' : ''}
      ${mode === 'primitive' ? 'alias = 0;' : ''}
      ${mode === 'open' ? 'alias = foreign();' : ''}
      console.log(alias?.length);
    `
    const { checker, storage, solved } = initializedAliasSources(text)
    if (mode === 'direct' || mode === 'cyclic') {
      assert.ok(storage)
      assert.deepEqual(
        storage.absences.map((type) => checker.typeToString(type)).sort(),
        mode === 'direct' ? ['null'] : ['null', 'undefined']
      )
      assert.ok(!solved.includes('forwarded'), 'the exact alias chain does not require the full source solver')
      assert.ok(!solved.includes('old'), 'the seeded alias cycle does not require the full source solver')
    } else {
      assert.equal(storage, null)
      assert.equal(
        solved.includes('foreign()'),
        mode === 'open',
        'an opaque source is solved only when no later literal rejects the family'
      )
    }
  }
})

test('initialized Array aliases follow direct and captured head argument sources', () => {
  for (const mode of ['ordinary', 'default', 'rebound', 'changed-bind'] as const) {
    const source = `export {};
      const record = { value: 7 };
      let left = null, right = null, alias = null;
      left = [record];
      right = [record];
      function commit(values ${mode === 'default' ? '= right' : ''}) {
        ${mode === 'rebound' ? 'values = foreign();' : ''}
        alias = values;
      }
      commit(left);
      commit(right);
      ${mode === 'changed-bind' ? 'commit.bind = foreign;' : ''}
      const deferred = commit.bind(null, right);
      deferred();
      console.log(alias?.length);
    `
    const { checker, storage, solved, ledger } = initializedAliasSources(source)
    if (mode === 'ordinary') {
      assert.ok(storage)
      assert.deepEqual(
        storage.absences.map((type) => checker.typeToString(type)),
        ['null']
      )
      assert.ok(!solved.includes('values'), 'stock bound head arguments do not require solving the formal')
      assert.ok(
        ledger.requirements().some(({ intrinsic, prototypeKeys }) => intrinsic === 'Function' && prototypeKeys?.names?.includes('bind'))
      )
    } else assert.ok(solved.includes('values'), `the ${mode} formal must use the existing full source solver`)
  }
})

test('initialized Array aliases prioritize a possible distinct allocation without assuming it runs', () => {
  for (const entered of [true, false]) {
    const { checker, storage, solved } = initializedAliasSources(`export {};
      const record = { value: 7 };
      let left = null, right = null, alias = null;
      left = [record];
      right = [record];
      const forwarded = left;
      let late = null;
      ${entered ? 'late = [];' : 'function never() { late = []; }'}
      alias = forwarded;
      alias = late;
      alias = right;
      console.log(alias?.length);
    `)
    assert.equal(solved[0], 'late', 'ask for the possible non-seed allocation before the expensive alias')
    assert.equal(solved.includes('forwarded'), !entered)
    if (entered) assert.equal(storage, null)
    else {
      assert.ok(storage)
      assert.deepEqual(
        storage.absences.map((type) => checker.typeToString(type)),
        ['null']
      )
    }
  }
})

test('emptyCollectionBindingCensus is unaffected (no program, nothing to bind)', () => {
  assert.equal(emptyCollectionBindingCensus.boundCount, 0)
})
