import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { compile } from '../compiler.js'
import { nodeOfOperation } from '../identity/ids.js'
import { allOperationsOf, type CallOperation, type GetOperation } from './model.js'

test('a discarded ordinary reflected construction enters the evaluated closure through its native call frame', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const run = (alternate: string) =>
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
        let count = 0;
        function increment() { count++; return 42; }
        ${alternate}
        function construct(target) { Reflect.construct(target, [], Alternate); }
        construct(increment);
        console.log(count);
      `
        ]
      ])
    })
  const reflected = (result: ReturnType<typeof run>) =>
    (result.irBodies ?? [])
      .flatMap((body) => [...body.blocks.values()].flatMap((block) => allOperationsOf(block)))
      .find((operation) => operation.kind === 'construct' && operation.entry?.kind === 'discarded-ordinary-reflect')
  const ordinary = run('function Alternate() { count += 10; }')
  assert.ok(ordinary.source, JSON.stringify([...ordinary.diagnostics.diagnostics, ...ordinary.refusals, ...ordinary.emissionRefusals]))
  const operation = reflected(ordinary)
  assert.ok(operation?.kind === 'construct')
  assert.equal(operation.result.representation.kind, 'void')
  assert.notEqual(operation.callee.value, operation.newTarget.value)
  assert.equal(reflected(run('const Alternate = () => { count += 10; };')), undefined)
})

test('a fresh array assigned into a field and passed inline shares its inferred relay element', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const run = (extra: string) =>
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
      function relay(owner, values) { return write(owner, values); }
      function write(owner, values) { if (values !== null) values.push({ view: true }); }
      function start(owner) { relay(owner, (owner.state = [])); relay(owner, null); }
      const owner = { state: null };
      start(owner);
      ${extra}`
        ]
      ])
    })
  const result = run('')
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  const relay = result.irBodies?.find((body) => body.functionName === 'relay')
  const argument = relay?.abi?.parameters[1]?.value
  assert.ok(argument?.kind === 'optional' && argument.absence === 'null')
  assert.ok(argument.payload.kind === 'array-object' && argument.payload.element.kind === 'record')
  const escaped = run('opaque(owner.state);')
  const fallback = escaped.irBodies?.find((body) => body.functionName === 'relay')?.abi?.parameters[1]?.value
  assert.ok(fallback?.kind === 'optional' && fallback.payload.kind === 'array-object')
  assert.notEqual(fallback.payload.element.kind, 'record')
})

test('a private factory return keeps the original nominal allocation from its normal completions', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const run = (early: string) =>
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
        function Box(lanes) { this.lanes = lanes; }
        function allocate(x) { return new Box(x); }
        function Other() { this.done = true; }
        function make(x, flag) {
          if (flag) return ${early};
          x = allocate(x);
          x.lanes = 2;
          return x;
        }
        const result = make(5, 'ours');
        console.log(result.lanes);
      `
        ]
      ])
    })
  const factoryAbi = (result: ReturnType<typeof run>) => result.irBodies?.find((body) => body.abi?.parameters.length === 2)?.abi
  const nominal = run('Other.opaque')
  assert.ok(nominal.certificate, JSON.stringify(nominal.refusals))
  assert.deepEqual(nominal.refusals, [])
  const closed = factoryAbi(nominal)?.result
  assert.ok(closed?.kind === 'optional')
  assert.equal(closed.absence, 'undefined')
  assert.equal(closed.payload.kind, 'native-record-ref')
  const allAllocated = run('allocate(2)')
  assert.deepEqual(allAllocated.refusals, [])
  assert.equal(factoryAbi(allAllocated)?.result.kind, 'native-record-ref')
  const mixed = factoryAbi(run('x'))?.result
  assert.ok(mixed?.kind === 'tagged-union')
  assert.deepEqual(mixed.arms.map(({ value }) => value.kind).sort(), ['native-record-ref', 'scalar'])
})

test('a physical receiver upcast preserves the original logical this and immediate method selection', () => {
  const entry = resolve('test/runtime/inline-native-method-logical-receiver.runtime.ts')
  const source = `
class Root {
  value = 3
  self(): this { return this }
  read(): number { return this.value }
}
class Child extends Root {
  extra = 5
  override read(): number { return this.value + this.extra }
}
const first = new Child()
const other = new Child()
const returned: Child = first.self()
console.log(returned.value, first.read.call(other))
`
  const result = compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, source]]), includeIr: true })
  const operations = (result.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap((block) => allOperationsOf(block)))
  const constants = new Map(
    operations.flatMap((operation) => (operation.kind === 'constant' ? [[operation.result.id, operation.text]] : []))
  )
  const getOf = (key: string): GetOperation => {
    const get = operations.find(
      (operation): operation is GetOperation => operation.kind === 'get' && constants.get(operation.key.value) === key
    )
    assert.ok(get)
    return get
  }
  const callOf = (get: GetOperation): CallOperation => {
    const call = operations.find(
      (operation): operation is CallOperation => operation.kind === 'call' && operation.callee.value === get.result.id
    )
    assert.ok(call)
    return call
  }
  const self = getOf('self')
  const immediate = callOf(self)
  assert.ok(immediate.receiver && immediate.thisArgument)
  assert.equal(immediate.thisArgument.value, self.receiver.value)
  assert.notEqual(immediate.receiver.value, immediate.thisArgument.value)
  assert.equal(immediate.target?.kind, 'direct')
  const read = getOf('read')
  const borrowed = callOf(read)
  assert.ok(borrowed.thisArgument)
  assert.notEqual(borrowed.thisArgument.value, read.receiver.value)
  assert.equal(borrowed.target?.kind ?? 'unresolved', 'unresolved')
})

test('a detached native method receives strict undefined in its physical receiver lane', () => {
  const entry = resolve('test/runtime/unbound-native-method-absence-transport.runtime.ts')
  const source = `
export {}
class NativeReceiver {
  self(): this { return this }
}
const instance = new NativeReceiver()
const detached = instance.self
console.log(detached())
`
  const result = compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, source]]), includeIr: true })
  const operations = (result.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap((block) => allOperationsOf(block)))
  const detached = operations.find(
    (operation): operation is CallOperation =>
      operation.kind === 'call' && operation.receiver?.representation.kind === 'class-ref' && operation.thisArgument === undefined
  )
  assert.ok(detached)
  const entered = operations.find((operation) => operation.kind === 'convert' && operation.result.id === detached.receiver!.value)
  assert.equal(entered?.kind, 'convert')
  if (entered?.kind === 'convert') assert.equal(entered.source.representation.kind, 'undefined')
  assert.notEqual(result.certificate, null, JSON.stringify(result.refusals))
})

test('bind materializes the finite source suffix before adapting the published rest signature', () => {
  const entry = resolve('test/runtime/native-logical-receiver-supported-entries.runtime.ts')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    closedScriptScope: true,
    includeIr: true
  })
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.equal(result.loweringBlockers.length, 0, JSON.stringify(result.loweringBlockers))
  assert.notEqual(result.certificate, null, JSON.stringify(result.refusals))
  assert.notEqual(result.source, null, JSON.stringify(result.emissionRefusals))
  const operations = (result.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const bound = operations.find((operation) => operation.kind === 'bind-callable' && operation.sourceAbi.receiver?.kind === 'array-object')
  assert.ok(bound && bound.kind === 'bind-callable')
  assert.equal(bound.sourceAbi.restFrom, null)
  assert.equal(bound.result.representation.kind, 'function-value-dispatch')
  if (bound.result.representation.kind === 'function-value-dispatch') assert.equal(bound.result.representation.abi.restFrom, null)
  const adapter = operations.find((operation) => operation.kind === 'convert' && operation.source.value === bound.result.id)
  assert.ok(adapter && adapter.kind === 'convert')
  assert.equal(adapter.result.representation.kind, 'function-value-dispatch')
  if (adapter.result.representation.kind === 'function-value-dispatch') assert.equal(adapter.result.representation.abi.restFrom, 0)
})

test('bind sees the callable selected by a complete switch before the local is reused', () => {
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
function click(name, flag) { return name.length + flag; }
function drag(name, flag) { return name.length + flag + 2; }
function wheel(name, flag) { return name.length + flag + 4; }
function connect(selector, name) {
  switch (selector) {
    case 1: var listener = click; break;
    case 2: listener = drag; break;
    default: listener = wheel;
  }
  const callback = listener.bind(null, name, 5);
  listener = false;
  if (listener) throw Error();
  return callback();
}
const selector = Math.random() > 0.5 ? 1 : 2;
if (connect(selector, "button") !== (selector === 1 ? 11 : 13)) throw Error('bound event');
`
      ]
    ])
  })
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.notEqual(result.source, null, JSON.stringify([...result.refusals, ...result.emissionRefusals]))
  const operations = (result.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const bind = operations.find((operation) => operation.kind === 'bind-callable')
  assert.ok(bind && bind.kind === 'bind-callable')
  assert.equal(bind.bound.length, 2)
  assert.equal(bind.source.representation.kind, 'function-value-dispatch')
})

test('a bound prefix keeps distinct original record layouts from a named slot and direct entry', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const run = (annotation = '', beforeCapture = '') =>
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
          const owner = { id: 1 };
          const inactive = { pending: false };
          function transition(owner, queue, pending, finished, callback) {
            if (queue !== null) {
              queue.state = pending;
              callback(queue.state);
              queue.state = finished;
            }
          }
          function mount(state) {
            const hook = {
              ${annotation}
              queue: null
            };
            if (state !== null) hook.queue = { pending: null, lanes: 0, dispatch: null, state };
            return hook;
          }
          function form() {
            return { queue: { pending: null, lanes: 0, dispatch: null, state: inactive } };
          }
          function direct() {
            const queue = form().queue;
            transition(owner, queue, inactive, inactive, value => console.log(value));
          }
          function capture(initial) {
            const hook = mount(initial);
            ${beforeCapture}
            const bound = transition.bind(null, owner, hook.queue, true, false);
            return bound;
          }
          mount(0);
          direct();
          capture(false)(value => console.log(value));
          capture(null)(value => console.log(value));`
        ]
      ])
    })
  const result = run()
  assert.ok(result.source, JSON.stringify([...result.refusals, ...result.emissionRefusals]))
  const bind = result.irBodies
    ?.flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
    .find((operation) => operation.kind === 'bind-callable')
  const slot = bind?.sourceAbi.parameters[1]?.value
  assert.ok(slot?.kind === 'optional' && slot.absence === 'null' && slot.payload.kind === 'tagged-union')
  assert.equal(slot.payload.arms.length, 2)
  assert.ok(slot.payload.arms.every(({ value }) => value.kind === 'record' || value.kind === 'native-record-ref'))
  assert.equal(run('/** @type {null} */').source, null)
  assert.equal(run('', 'hook.queue = JSON.parse("{}");').source, null)
})

test('a returned array uses the native value from an exact later local assignment', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const run = (annotation = '', before = '', after = '') =>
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
          function invoke(n, callback) { callback(n); }
          function seed() { return { id: 5 }; }
          function build() {
            ${annotation}
            let value = seed();
            ${before}
            value = invoke.bind(null, value.id);
            return [false, value];
          }
          const pair = build();
          ${after}
          console.log(pair[0]);`
        ]
      ])
    })
  const result = run()
  assert.ok(result.source, JSON.stringify([...result.refusals, ...result.emissionRefusals]))
  const array = result.irBodies
    ?.flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
    .find((operation) => operation.kind === 'allocate-array-object')
  const layout = array?.result.representation
  assert.equal(layout?.kind, 'array-object')
  const element = layout?.kind === 'array-object' ? layout.element : null
  const present = element?.kind === 'optional' ? element.payload : element
  assert.equal(present?.kind, 'tagged-union')
  assert.ok(present?.kind === 'tagged-union' && present.arms.some(({ value }) => value.kind === 'function-value-dispatch'))
  assert.equal(run('/** @type {{ id: number }} */').source, null)
  assert.equal(run('', 'value = seed();').source, null)
  assert.equal(run('', '', 'pair[1] = seed();').source, null)
})

test('a fixed index of an unchanged returned array keeps its callable through a const binding', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const run = (effect = '') =>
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
          function invoke(n, callback) { callback(n); }
          function seed() { return { id: 5 }; }
          function build() {
            let value = seed();
            value = invoke.bind(null, value.id);
            return [false, value];
          }
          const pair = build();
          ${effect}
          const callback = pair[1];
          if (typeof callback === 'function') callback(n => console.log(n));`
        ]
      ])
    })
  const carrierOf = (result: ReturnType<typeof run>) => {
    const read = [...result.graph.operations.values()].find(
      (operation) =>
        operation.family === 'property' &&
        operation.internalMethod === 'get' &&
        result.textOfNode(nodeOfOperation(operation.id)) === 'pair[1]'
    )
    const value = read?.results[0]
    return value && result.representations.plan.selected.get(value.id)
  }
  const result = run()
  assert.ok(result.source, JSON.stringify([...result.refusals, ...result.emissionRefusals]))
  assert.equal(carrierOf(result)?.kind, 'function-value-dispatch')
  for (const effect of [
    'pair[1] = false;',
    'Object.defineProperty(Array.prototype, "1", { value: false, configurable: true });',
    'if (Date.now() > 0) pair.pop();'
  ])
    assert.notEqual(carrierOf(run(effect))?.kind, 'function-value-dispatch', effect)
})

test('a typeof branch excludes numeric operands only for a sealed nonnumeric input', () => {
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
function asText(value) {
  if ("string" === typeof value) return value;
  if ("number" === typeof value || "bigint" === typeof value) return "" + value;
  return "other";
}
console.log(asText('x'), asText(false), asText(void 0));
${extra}
`
        ]
      ])
    })
  const excluded = build('')
  assert.ok(excluded.source, JSON.stringify([...excluded.refusals, ...excluded.emissionRefusals]))
  const active = build('console.log(asText(3));')
  assert.ok(active.source, JSON.stringify([...active.refusals, ...active.emissionRefusals]))
  const hasStringAddition = (result: typeof active) =>
    (result.irBodies ?? []).some((body) =>
      [...body.blocks.values()].some((block) =>
        allOperationsOf(block).some((operation) => operation.kind === 'compute' && operation.operator === '+')
      )
    )
  assert.equal(hasStringAddition(excluded), false)
  assert.equal(hasStringAddition(active), true)
})

test('a loose null guard excludes a branch only for closed nullish origins', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const build = (extra: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
export {};
function schedule(callback) {
  if (null != callback) console.log("entered with a value");
}
schedule(void 0);
schedule(null);
${extra}
`
        ]
      ])
    })
  const excluded = build('')
  assert.ok(excluded.source, JSON.stringify(excluded.refusals))
  assert.doesNotMatch(excluded.source, /entered with a value/)
  const active = build('schedule(false);')
  assert.ok(active.source, JSON.stringify(active.refusals))
  assert.match(active.source, /entered with a value/)
})

test('reflected construction transports a distinct ordinary prototype without demanding its construct frame', () => {
  const entry = resolve('test/runtime/reflect-fieldless-new-target.runtime.js')
  const result = compile({ rootFileNames: [entry], projectFileName: null, javaScriptSources: true, includeIr: true })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  const operations = (result.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const self = operations.find((operation) => operation.kind === 'construct' && operation.callee.value === operation.newTarget.value)
  assert.ok(self?.kind === 'construct' && self.callee.representation.kind === 'function-and-constructor')
  const distinct = operations.find((operation) => operation.kind === 'construct' && operation.callee.value !== operation.newTarget.value)
  assert.ok(distinct?.kind === 'construct' && distinct.reflectedNewTargetPrototype)
  assert.equal(distinct.newTarget.representation.kind, 'function-value-dispatch')
})

test('a reflected newTarget cannot skip its inherited setter on a typed constructor field', () => {
  const entry = resolve('test/runtime/reflect-fieldless-new-target.runtime.js')
  for (const demand of ['', 'try { Reflect.construct(Fake, []) } catch {}']) {
    const source = `// @ts-nocheck
      export {};
      let hits = 0;
      function Target() { this.marker = 1 }
      function Fake() { throw Error('newTarget cannot run') }
      ${demand}
      Object.defineProperty(Fake.prototype, 'marker', { set() { hits++ } });
      Reflect.construct(Target, [], Fake);
      console.log(hits);`
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([[entry, source]]),
      includeIr: true
    })
    assert.ok(result.source === null, demand || 'newTarget with no explicit self construction')
    const operations = (result.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
    assert.ok(!operations.some((operation) => operation.kind === 'construct' && operation.callee.value !== operation.newTarget.value))
  }
})
