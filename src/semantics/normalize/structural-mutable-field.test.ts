import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { compile } from '../../compiler.js'
import { createStructuralTypeTable } from '../model/structural-type-table.js'
import type { StructuralMember, StructuralShape } from '../model/structural-types.js'
import { createIdentityTable } from './identities.js'
import { createStructuralMapper } from './structural.js'
import { indexValueFlow } from './flow/value-flow.js'
import { adjacentDataPropertyReplacementOf } from './flow/value-provenance.js'
import { wholeProgram } from './reachability.js'
import { attachDeferredIntrinsicProtocolLedger, createDeferredIntrinsicProtocolLedger } from './deferred-intrinsic-protocols.js'
import { createMutableFieldResolver } from './structural-mutable-field.js'
import { createLocalUnionResolver } from './structural-local-union.js'
import { recordStorageFamilies } from './record-storage-families.js'
import { emptyParameterBindingCensus } from './parameter-bindings.js'
import { sourceValueSessionOf } from './flow/source-value-session.js'
import { attachSourceNativeGlobals } from '../host-declaration-provenance.js'
import { nodeOfOperation, operationOfResult } from '../../identity/ids.js'
import { allOperationsOf } from '../../ir/model.js'

test('a shorthand callback field shares the exact mutable layout of a longhand initializer', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const run = (member: string, reset = 'null', annotation = '') =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          const queue = [];
          function push(heap, task) { heap.push(task) }
          function peek(heap) { return heap.length === 0 ? null : heap[0] }
          function first(flag) { return flag ? last : null }
          function last(flag) { console.log(flag); return null }
          ${annotation}
          function schedule(callback) { const task = { id: 1, ${member} }; push(queue, task); return task; }
          function cancel(task) { task.callback = ${reset} }
          function flush() {
            let currentTask = peek(queue);
            while (currentTask !== null) {
              const callback = currentTask.callback;
              if (typeof callback === 'function') {
                currentTask.callback = null;
                const continuation = callback(false);
                if (typeof continuation === 'function') { currentTask.callback = continuation; return; }
              }
              queue.pop();
              currentTask = peek(queue);
            }
          }
          cancel(schedule(last)); schedule(first); flush();`
        ]
      ])
    })
  for (const member of ['callback', 'callback: callback']) {
    const result = run(member)
    assert.ok(result.certificate, JSON.stringify(result.refusals))
    assert.equal(run(member, 'opaque()').certificate, null)
  }
  const stated = '/** @param {(flag: boolean) => Function | null} callback */'
  assert.deepEqual(
    run('callback', 'null', stated).refusals.map(({ key }) => key),
    run('callback: callback', 'null', stated).refusals.map(({ key }) => key)
  )
})

test('a later terminal bind keeps the task callback in its native nullable slot', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const build = (extra = '') =>
    compile({
      rootFileNames: [entry],
      javaScriptSources: true,
      closedScriptScope: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          /** @param {boolean} expired @returns {null} */
          function done(expired) { return null }
          /** @param {boolean} expired @returns {typeof done | null} */
          function work(expired) { return expired ? null : done }
          function cancel(task) { task.callback = null }
          function run(currentTask, now) {
            const callback = currentTask.callback;
            if (typeof callback === 'function') {
              currentTask.callback = null;
              const continuation = callback(currentTask.expirationTime <= now);
              if (typeof continuation === 'function') currentTask.callback = continuation;
            }
          }
          function schedule(callback) { return { callback, expirationTime: 123 }; }
          const task = schedule(work);
          run(task, 100);
          const root = { callbackNode: task };
          function plan(root, branch) {
            var held = root.callbackNode;
            if (branch) {
              if (held !== null) cancel(held);
              held = work.bind(null);
              root.callbackNode = schedule(held);
              return 1;
            }
            if (held !== null) cancel(held);
            return 2;
          }
          plan(root, true);
          plan(root, false);
          ${extra}`
        ]
      ])
    })
  const result = build()
  assert.ok(result.source, JSON.stringify(result.refusals))
  assert.deepEqual(result.refusals, [])
  const operations = (result.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  assert.ok(
    operations.some(
      (operation) =>
        operation.kind === 'set' &&
        result.textOfNode(nodeOfOperation(operationOfResult(operation.lineage))) === 'task.callback' &&
        operation.receiver.representation.kind === 'record' &&
        operation.value.representation.kind === 'optional'
    )
  )
  assert.ok(!build('globalThis.opaque(task);').source, 'an opaque call can publish and mutate the task')
  assert.ok(!build('cancel(globalThis.opaque());').source, 'cancellation can receive a different allocation')
})

test('a rebound inferred local sizes a published queue slot from its exact native writer', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  // Keep the initial value genuinely unknown and publish the queue before
  // installing dispatch. Unbound stand-ins would throw before the store.
  const build = (annotation = '', beforeStore = '', afterStore = '') =>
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
          function unknownValue() { return JSON.parse('null'); }
          let exposed;
          function expose(value) { exposed = value; }
          /** @param {number} input */
          function complete(queue, input) { queue.pending = input; }
          function make() {
            ${annotation} let scratch = unknownValue();
            scratch = { pending: null, dispatch: null };
            expose(scratch);
            const bound = complete.bind(null, scratch);
            ${beforeStore}
            scratch.dispatch = bound;
            ${afterStore}
            return scratch;
          }
          make().dispatch(1);
          console.log(exposed.pending);`
        ]
      ])
    })
  const inferred = build()
  assert.ok(inferred.certificate, JSON.stringify(inferred.refusals))
  assert.match(inferred.source ?? '', /gea::Optional<gea::CallableObject<void\(double\)>> dispatch;/)
  assert.match(inferred.source ?? '', /writeLiveField\([^\n]*LiteralFieldKey\{"dispatch"/)
  const stated = build('/** @type {{ pending: null, dispatch: null } | undefined} */')
  assert.equal(stated.source, null)
  assert.ok(
    stated.refusals.some((refusal) => refusal.key.startsWith('conversion:function-value-dispatch') && refusal.key.endsWith('->null'))
  )
  const open = build('', '', 'scratch.dispatch = unknownValue();')
  assert.equal(open.source, null)
  const accessor = build('', "Object.defineProperty(scratch, 'dispatch', { get() { return null; }, set(value) { expose(value); } });")
  assert.equal(accessor.source, null)
  assert.ok(accessor.refusals.some((refusal) => refusal.key.includes('defineProperty')))
})

test('a fresh constructor Set sizes an inferred null slot before a later publication', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const check = (annotation = '', before = '', after = '') => {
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
        function createFiber(tag) { return {tag, stateNode:null}; }
        function Root(info) {
          this.info = info;
          ${annotation} this.current = this.pendingChildren = null;
        }
        function createRoot(container) {
          container = new Root(container);
          const fiber = createFiber(3);
          ${before}
          container.current = fiber;
          fiber.stateNode = container;
          ${after}
          return container;
        }
        /** @type {any} */ let external;
        try { external = JSON.parse('null'); } catch (_) {}
        const root = createRoot('host');
        if (external) external(root);
        console.log(root.current.stateNode.info);
      `
        ]
      ])
    })
    const store = [...result.graph.operations.values()].find(
      (operation) =>
        operation.family === 'property' && (result.textOfNode(nodeOfOperation(operation.id)) ?? '').endsWith('container.current')
    )
    assert.ok(store)
    const nullConversion = result.refusals.some(
      (refusal) => refusal.owner === store.id && refusal.key.startsWith('conversion:') && refusal.key.endsWith('->null')
    )
    return { result, nullConversion, store }
  }
  assert.equal(check().nullConversion, false)
  assert.equal(
    check('/** @type {null} */').result.refusals.some((refusal) => refusal.stage === 'certify'),
    false
  )
  const descriptor = check('', "Object.defineProperty(container, 'current', { get() { return null; } });")
  // The host operation can be refused before a store conversion is demanded.
  // Inspect the layout itself so a widened or boxed field cannot pass this test.
  const receiver = descriptor.store.operands.find((operand) => operand.role === 'receiver')
  assert.ok(receiver)
  const types = descriptor.result.graph.structuralTypes
  const root = types.get(receiver.type)?.shape
  assert.ok(root?.kind === 'declared' && root.body)
  const body = types.get(root.body)?.shape
  assert.ok(body?.kind === 'object')
  const current = body.members.find((member) => member.key.kind === 'string' && member.key.value === 'current')
  assert.ok(current)
  assert.deepEqual(types.get(current.type)?.shape, { kind: 'primitive', primitive: 'null' })
  assert.equal(descriptor.result.source, null)
  assert.ok(descriptor.result.refusals.some((refusal) => refusal.key === 'host-member-call:ObjectConstructor.defineProperty'))
  const unknown = check('', '', 'container.current = unknownValue();')
  assert.equal(unknown.result.source, null)
  assert.ok(unknown.result.refusals.some((refusal) => refusal.stage === 'certify'))
})

test('a repeated private factory retains a native record in an inferred constructor slot across reciprocal stores', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const check = (afterLink: boolean, descriptor = '') => {
    const placement = 'fiber.state = { value };'
    const body = `
          export {};
          function Fiber() { this.state = null; this.owner = null; }
          function allocate() { return new Fiber(); }
          function Root() { this.current = null; }
          function bootstrap(value) {
            const root = new Root();
            const fiber = allocate();
            ${descriptor}
            ${afterLink ? '' : placement}
            root.current = fiber;
            fiber.owner = root;
            ${afterLink ? placement : ''}
            return fiber;
          }
          console.log(bootstrap(1).state.value);
          console.log(bootstrap(2).state.value);
          `
    const { checker, flow, access, ledger } = inspect(body, 'js')
    const store = access('fiber.state')
    const root = ledger.capture(() => sourceValueSessionOf(checker, flow).freshConstructedDataStoreRootOf(store)).value
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([[entry, `// @ts-nocheck\n${body}`]])
    })
    const write = [...result.graph.operations.values()].find(
      (operation) => operation.family === 'property' && (result.textOfNode(nodeOfOperation(operation.id)) ?? '').endsWith('fiber.state')
    )
    assert.ok(write)
    return { result, root, refusals: result.refusals.filter((refusal) => refusal.owner === write.id) }
  }
  for (const afterLink of [false, true]) {
    const { root, refusals } = check(afterLink)
    assert.equal(root?.getText(), 'new Fiber()')
    assert.deepEqual(refusals, [])
  }
  const descriptor = check(true, "Object.defineProperty(fiber, 'state', { get() { return null; } });")
  assert.equal(descriptor.root, null)
  assert.equal(descriptor.result.source, null)
  assert.ok(descriptor.result.refusals.some((refusal) => refusal.stage === 'certify'))
})

test('a named Get retains the original present write and missing receiver alternatives', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([
      [
        entry,
        `
          // @ts-nocheck
          function run(pick) {
            const owner = { next: null };
            owner.next = { tag: 1 };
            const target = pick ? owner : { other: 1 };
            console.log(target.next);
          }
          run(Math.random() > 0.5);
        `
      ]
    ])
  })
  assert.deepEqual(result.refusals, [])
  assert.ok(result.certificate)
  const read = [...result.graph.operations.values()].find(
    (operation) =>
      operation.family === 'property' &&
      operation.internalMethod === 'get' &&
      result.textOfNode(nodeOfOperation(operation.id)) === 'target.next'
  )
  assert.ok(read?.family === 'property')
  assert.equal(read.nativeOwnSlot?.roots.length, 2)
  assert.equal(read.normalResult, undefined)
  const shape = result.graph.structuralTypes.get(read.results[0]!.type)?.shape
  assert.ok(shape?.kind === 'union')
  const arms = shape.members.map((arm) => result.graph.structuralTypes.get(arm)?.shape)
  assert.ok(
    arms.some((arm) => arm?.kind === 'object' && arm.members.some((member) => member.key.kind === 'string' && member.key.value === 'tag'))
  )
  assert.ok(arms.some((arm) => arm?.kind === 'primitive' && arm.primitive === 'undefined'))
})

test('a plain Set cites its evaluated payload when the inferred property only reports absence', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([
      [
        entry,
        `
          // @ts-nocheck
          function make() { return { next: null }; }
          function run(pick) {
            const owner = make();
            const target = pick ? owner : { other: 1 };
            if (pick) target.next = { tag: 1 };
            else target.next = null;
          }
          run(Math.random() > 0.5);
        `
      ]
    ])
  })
  assert.deepEqual(result.diagnostics.diagnostics, [])
  assert.ok(
    result.refusals.some(
      (refusal) => refusal.stage === 'certify' && refusal.reason.includes('from record(') && refusal.reason.includes(' to null (')
    )
  )
  const stores = [...result.graph.operations.values()].filter(
    (operation) =>
      operation.family === 'property' &&
      operation.internalMethod === 'set' &&
      result.textOfNode(nodeOfOperation(operation.id)) === 'target.next'
  )
  assert.equal(stores.length, 2)
  const types = stores.map((store) => {
    const value = store.operands.find((operand) => operand.role === 'value')
    assert.ok(value?.source.kind === 'result')
    return result.graph.structuralTypes.get(value.type)?.shape
  })
  assert.ok(
    types.some(
      (type) => type?.kind === 'object' && type.members.some((member) => member.key.kind === 'string' && member.key.value === 'tag')
    )
  )
  const absence = types.find((type) => type?.kind === 'union')
  assert.ok(absence?.kind === 'union')
  const absenceKinds = absence.members.map((arm) => {
    const type = result.graph.structuralTypes.get(arm)?.shape
    assert.ok(type?.kind === 'primitive')
    return type.primitive
  })
  assert.deepEqual(absenceKinds.sort(), ['null', 'undefined'])
})

test('a chained Set cites the inner assignment result instead of its checker expression type', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = 'outer.value = inner.value = Object.assign({ tag: 1 }, { extra: 2 })'
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
         export {};
         function apply() {
           const outer = { value: null };
           const inner = { value: null };
           ${source};
           console.log(outer.value === inner.value);
         }
         apply();`
      ]
    ])
  })
  const outer = [...result.graph.operations.values()].find(
    (operation) =>
      operation.family === 'computation' && operation.form === 'assignment' && result.textOfNode(nodeOfOperation(operation.id)) === source
  )
  const operand = outer?.operands.find(({ role }) => role === 'value')
  assert.ok(operand?.source.kind === 'result')
  const innerResult = operand.source.result
  const inner = result.graph.operations.get(operationOfResult(innerResult))
  assert.ok(inner?.family === 'computation' && inner.form === 'assignment')
  assert.equal(operand.type, inner.results.find(({ id }) => id === innerResult)?.type)
})

test('a returned captured cell uses the proven fresh record layout after both arms install it', () => {
  const check = (replacement: string, earlierExit = '') => {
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
           const foreign = { payload: 'foreign', next: null };
           let cursor = null;
           const holder = { head: null };
           function seed() { cursor = foreign; }
           seed();
           ${replacement}
           function mount() {
             ${earlierExit}
             const fresh = { payload: null, next: null };
             Math.random() > 0.5 ? (holder.head = cursor = fresh) : (cursor = cursor.next = fresh);
             return cursor;
           }
           mount().payload = 11;`
        ]
      ])
    })
    const call = [...result.graph.operations.values()].find(
      (operation) => operation.family === 'invocation' && result.textOfNode(nodeOfOperation(operation.id)) === 'mount()'
    )
    assert.ok(call?.family === 'invocation')
    const callType = call.results[0]!.type
    const read = [...result.graph.operations.values()].find((operation) => operation.family === 'binding' && operation.exactReadAlias)
    return { kind: result.graph.structuralTypes.get(callType)?.shape.kind, readMatches: read?.results[0]?.type === callType }
  }
  assert.deepEqual(check(''), { kind: 'object', readMatches: true })
  assert.equal(check('Object.defineProperty(holder, "head", { set(value) { cursor = foreign; } });').kind, 'union')
  assert.equal(check('', 'if (Math.random() > 0.5) return cursor;').kind, 'union')
})

test('a same-named field copy keeps its original record slot beside an absent array arm', () => {
  const check = (captured: boolean, arrayWrite = '', allowPrototype = true) => {
    const source = `
      const first = { baseState: null };
      first.baseState = 5;
      const other = [];
      ${arrayWrite}
      ${
        captured
          ? `let currentHook = null;
           currentHook = Math.random() > 0.5 ? first : other;
           function clone() { return { baseState: currentHook.baseState }; }
           clone();`
          : `function clone(currentHook) { return { baseState: currentHook.baseState }; }
           clone(Math.random() > 0.5 ? first : other);`
      }
    `
    const { checker, flow, ledger, access } = inspect(source, 'js')
    const read = access('currentHook.baseState')
    const session = sourceValueSessionOf(checker, flow)
    const { value } = ledger.capture(
      () => session.ownSlotOf(read.expression, 'baseState', read),
      (requirement) => allowPrototype || requirement.intrinsic !== 'Array' || !requirement.prototypeKeys?.names?.includes('baseState')
    )
    return value
  }
  for (const captured of [false, true]) {
    const slot = check(captured)
    assert.ok(slot?.sealedOrdinaryRead)
    assert.deepEqual(
      slot.roots.map(({ root, values }) => [root.getText(), values.map((value) => value.getText())]),
      [['{ baseState: null }', ['null', '5']]]
    )
    assert.equal(check(captured, 'other.baseState = 47;'), null)
    assert.equal(check(captured, '', false), null)
  }
})

test('a direct mixed array and record Get publishes both field and absence receipts', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const check = (arrayWrite: string) => {
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
           export {};
           function makeHook() { return { baseState: null, next: null }; }
           function other() { const array = []; ${arrayWrite} return array; }
           function keep(input) { return input; }
           function read(hook) { return hook.baseState; }
           const first = makeHook();
           first.baseState = 5;
           const chosen = Math.random() > 0.5 ? first : other();
           console.log(read(keep(chosen)));`
        ]
      ])
    })
    const read = [...result.graph.operations.values()].find(
      (operation) => operation.family === 'property' && result.textOfNode(nodeOfOperation(operation.id)) === 'hook.baseState'
    )
    assert.ok(read?.family === 'property')
    return {
      arrayAbsent: read.exactAbsentMemberArms?.some((arm) => result.graph.structuralTypes.get(arm)?.shape.kind === 'array') === true,
      slot: read.nativeOwnSlot,
      emitted: result.source !== null
    }
  }
  const ordinary = check('')
  assert.equal(ordinary.arrayAbsent, true)
  assert.equal(ordinary.slot?.sealedOrdinaryRead, true)
  assert.equal(ordinary.slot?.roots.length, 1)
  assert.equal(ordinary.emitted, true)
  assert.equal(check('array.baseState = 47;').arrayAbsent, false)
})

test('a strict null sibling snapshot selects only the original records that can execute the store', () => {
  const check = (replacement: string, rebind = '') => {
    const { checker, flow, ledger, access } = inspect(
      `const active = { last: null, first: null };
       const foreign = { effects: null };
       function install(queue) {
         const saved = queue.last;
         ${rebind}
         null === saved ? (queue.first = { update: true }) : 0;
       }
       ${replacement}
       install(Math.random() > 0.5 ? active : foreign);`,
      'js'
    )
    const write = access('queue.first')
    const session = sourceValueSessionOf(checker, flow)
    const proof = ledger.capture(
      () => ({
        nominated: session.siblingNullStoreSnapshotOf(write) !== null,
        roots: session.ordinaryNamedDataWriteRootsOf(write, false)?.map(({ root }) => root.getText()) ?? null,
        slot: session.ownSlotOf(write.expression, 'first', write)
      }),
      () => true
    ).value
    return proof
  }
  for (const replacement of ['', 'foreign.last = { prior: true };']) {
    const proof = check(replacement)
    assert.equal(proof.nominated, true)
    assert.deepEqual(proof.roots, ['{ last: null, first: null }'])
    assert.equal(proof.slot?.sealedOrdinaryWrite, true)
    assert.equal(proof.slot?.roots.length, 1)
  }
  const liveForeign = check('foreign.last = null;')
  assert.ok(liveForeign.roots?.includes('{ effects: null }'))
  assert.equal(liveForeign.slot, null)
  assert.equal(check("Object.defineProperty(foreign, 'last', { get() { return null; } });").slot, null)
  assert.equal(check('', 'queue = foreign;').nominated, false)
})

test('a strict null sibling store requests the original slot without a receiver layout projection', () => {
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
        const active = { last: null, first: null };
        function install(queue) {
          const saved = queue.last;
          if (saved === null) queue.first = { update: true };
        }
        install(Math.random() > 0.5 ? active : null);
      `
      ]
    ])
  })
  assert.deepEqual(result.refusals, [])
  assert.ok(result.certificate)
  const write = [...result.graph.operations.values()].find(
    (operation) =>
      operation.family === 'property' &&
      operation.internalMethod === 'set' &&
      result.textOfNode(nodeOfOperation(operation.id)) === 'queue.first'
  )
  assert.ok(write?.family === 'property')
  assert.equal(write.nativeOwnSlot?.sealedOrdinaryWrite, true)
  assert.equal(write.nativeOwnSlot?.roots.length, 1)
  assert.equal(write.operands.find(({ role }) => role === 'receiver')?.asserted, undefined)
})

test('a same-named scalar copy requests the complete original record receipt', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const check = (replacement: string) => {
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
           export {};
           const first = { baseState: null, next: null };
           first.baseState = 5;
           const second = { baseState: 'ready', other: true };
           ${replacement}
           let currentHook = null;
           currentHook = Math.random() > 0.5 ? first : second;
           function clone() { return { baseState: currentHook.baseState }; }
           const copy = clone();
           console.log(copy.baseState);`
        ]
      ])
    })
    const read = [...result.graph.operations.values()].find(
      (operation) => operation.family === 'property' && result.textOfNode(nodeOfOperation(operation.id)) === 'currentHook.baseState'
    )
    assert.ok(read?.family === 'property')
    return { slot: read.nativeOwnSlot, emitted: result.source !== null }
  }
  const ordinary = check('')
  assert.equal(ordinary.slot?.sealedOrdinaryRead, true)
  assert.equal(ordinary.slot?.roots.length, 2)
  assert.equal(ordinary.emitted, true)
  assert.equal(check("Object.defineProperty(first, 'baseState', { get() { return 73; } });").slot, undefined)
})

test('record payload stores carry the original closed entry allocation', () => {
  const formalKeepsAllocation = (extra: string, annotation = '') => {
    const entry = resolve('test/runtime/typed-shared-view-preserves-field-aliases.runtime.js')
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `
          export {};
          function make(tag) { return { tag: tag, next: null }; }
          /** @returns {any} */
          function allocate() { return make(1); }
          /** @returns {any} */
          function foreign() { return { tag: 2, next: null }; }
          ${annotation}
          function save(payload) {
            const queue = { first: null, last: null };
            queue.first = payload;
            queue.last = payload;
            return queue;
          }
          const holder = { current: null };
          holder.current = allocate();
          ${extra}
          console.log(save(holder.current));
        `
        ]
      ])
    })
    const textOf = (operation: Parameters<typeof nodeOfOperation>[0]) => result.textOfNode(nodeOfOperation(operation))
    const allocation = [...result.graph.operations.values()].find(
      (operation) => operation.family === 'allocation' && textOf(operation.id) === '{ tag: tag, next: null }'
    )
    const read = [...result.graph.operations.values()].find(
      (operation) => operation.family === 'binding' && operation.action === 'read' && textOf(operation.id) === 'payload'
    )
    assert.ok(allocation && read)
    const shape = result.graph.structuralTypes.get(read.results[0]!.type)?.shape
    return shape?.kind === 'union' && shape.members.includes(allocation.results[0]!.type)
  }
  assert.ok(formalKeepsAllocation(''))
  assert.equal(formalKeepsAllocation('if (Math.random() > 0.5) holder.current = foreign();'), false)
  assert.equal(formalKeepsAllocation('', '/** @param {any} payload */'), false)
})

test('named reads through an unchanged snapshot or field copy nominate the closed nominal receiver', () => {
  const receiverShape = (use: string, extra: string) => {
    const entry = resolve('test/runtime/typed-shared-view-preserves-field-aliases.runtime.js')
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `
          export {};
          function Frame(tag) { this.tag = tag; this.queue = { first: 1, last: 2 }; }
          function make(tag) { return new Frame(tag); }
          /** @returns {any} */
          function relay() { return make(1); }
          function clone(owner) {
            ${use}
          }
          const holder = { current: null };
          holder.current = relay();
          ${extra}
          console.log(clone(holder.current));
        `
        ]
      ])
    })
    const read = [...result.graph.operations.values()].find(
      (operation) =>
        operation.family === 'binding' && operation.action === 'read' && result.textOfNode(nodeOfOperation(operation.id)) === 'owner'
    )
    assert.ok(read)
    const shape = result.graph.structuralTypes.get(read.results[0]!.type)?.shape
    return shape?.kind === 'union' ? shape.members.map((arm) => result.graph.structuralTypes.get(arm)?.shape) : [shape]
  }
  const snapshot = 'const snapshot = owner.queue; return { first: snapshot.first, last: snapshot.last };'
  const unchanged = snapshot.replace('const', 'let')
  const mutable = unchanged.replace('return', 'if (Math.random() > 0.5) snapshot = { first: 3, last: 4 }; return')
  const copy = 'const target = { queue: null }; target.queue = owner.queue; return owner.tag;'
  const foreign = 'if (Math.random() > 0.5) holder.current = { tag: 2, queue: { first: 3, last: 4 } };'
  const closed = receiverShape(snapshot, '')
  assert.ok(closed.some((shape) => shape?.kind === 'declared'))
  assert.ok(closed.some((shape) => shape?.kind === 'primitive' && shape.primitive === 'null'))
  assert.ok(receiverShape(unchanged, '').some((shape) => shape?.kind === 'declared'))
  assert.equal(
    receiverShape(mutable, '').some((shape) => shape?.kind === 'declared'),
    false
  )
  assert.equal(
    receiverShape(snapshot, foreign).some((shape) => shape?.kind === 'declared'),
    false
  )
  const copied = receiverShape(copy, '')
  assert.ok(copied.some((shape) => shape?.kind === 'declared'))
  assert.ok(copied.some((shape) => shape?.kind === 'primitive' && shape.primitive === 'null'))
  assert.equal(
    receiverShape(copy, foreign).some((shape) => shape?.kind === 'declared'),
    false
  )
})

const inspect = (
  source: string,
  extension: 'ts' | 'js' = 'ts',
  ambient?: string,
  argumentsAt?: typeof emptyParameterBindingCensus.argumentsAt,
  sourceProof?: Parameters<typeof createStructuralMapper>[24]
) => {
  const entry = resolve(`test/runtime/typed-shared-view-preserves-field-aliases.runtime.${extension}`)
  const ambientFile = resolve('test/fixtures/native-holder-proof.d.ts')
  const options: ts.CompilerOptions = { strict: true, target: ts.ScriptTarget.ES2022, types: [], allowJs: extension === 'js' }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === entry
      ? ts.createSourceFile(name, `export {};\n${source}`, version, true)
      : ambient !== undefined && resolve(name) === ambientFile
        ? ts.createSourceFile(name, ambient, version, true)
        : original(name, version, ...rest)
  const program = ts.createProgram(ambient === undefined ? [entry] : [entry, ambientFile], options, host)
  assert.equal(program.getSemanticDiagnostics().filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error).length, 0)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)!
  const flow = indexValueFlow(checker, [file], wholeProgram)
  const ledger = createDeferredIntrinsicProtocolLedger()
  attachDeferredIntrinsicProtocolLedger(flow, ledger)
  const table = createStructuralTypeTable()
  const identities = createIdentityTable(program, checker)
  const mapper = createStructuralMapper(
    checker,
    identities,
    table,
    undefined,
    undefined,
    argumentsAt === undefined ? undefined : { ...emptyParameterBindingCensus, argumentsAt },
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
    sourceProof
  )
  const access = (text: string, matches: (node: ts.PropertyAccessExpression) => boolean = () => true): ts.PropertyAccessExpression => {
    let found: ts.PropertyAccessExpression | undefined
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAccessExpression(node) && node.getText(file) === text && matches(node)) found = node
      ts.forEachChild(node, visit)
    }
    visit(file)
    assert.ok(found, text)
    return found
  }
  const field = (owner: string): ts.PropertyDeclaration => {
    let found: ts.PropertyDeclaration | undefined
    const visit = (node: ts.Node): void => {
      if (ts.isClassDeclaration(node) && node.name?.text === owner)
        found = node.members.find((member): member is ts.PropertyDeclaration => ts.isPropertyDeclaration(member))
      ts.forEachChild(node, visit)
    }
    visit(file)
    assert.ok(found, owner)
    return found
  }
  const members = (value: ReturnType<typeof mapper.typeAt>): readonly string[] => {
    const shape = table.get(value).shape
    if (shape.kind === 'union') return [...new Set(shape.members.flatMap(members))].sort()
    if (shape.kind === 'primitive') return [shape.primitive]
    if (shape.kind === 'literal') return [shape.primitive]
    return [shape.kind]
  }
  return { checker, mapper, table, flow, ledger, access, field, members, ambientFile, identities }
}

test('prototype argument inference preserves a reserved ordinary class carrier', () => {
  const run = (withPrototype: boolean) => {
    const { field, identities, table, mapper } = inspect(
      `
        class Frame { value = 0 }
        function sink(arg: ${withPrototype ? 'Frame | Date' : 'Frame'}) { void arg }
        sink(new Frame())
        ${withPrototype ? 'sink(Date.prototype)' : ''}
      `,
      'ts',
      undefined,
      (parameter) =>
        parameter
          .getSourceFile()
          .statements.filter(ts.isExpressionStatement)
          .map(({ expression }) => {
            assert.ok(ts.isCallExpression(expression))
            return expression.arguments[0]!
          })
    )
    const declaration = field('Frame').parent
    const sink = declaration.getSourceFile().statements.find(ts.isFunctionDeclaration)
    assert.ok(sink)
    const reserved = table.anchor(`class-instance:${identities.declarationIdOf(declaration)}:`).id
    const result = mapper.typeAt(sink.parameters[0]!)
    assert.ok(table.isOpen(reserved))
    if (withPrototype) {
      const union = table.get(result).shape
      assert.equal(union.kind, 'union')
      assert.ok(union.members.includes(reserved))
      const prototype = declaration.getSourceFile().statements.filter(ts.isExpressionStatement).at(-1)?.expression
      assert.ok(prototype && ts.isCallExpression(prototype))
      assert.ok(union.members.includes(mapper.typeAt(prototype.arguments[0]!)))
    } else assert.equal(result, reserved)
    table.abandon(reserved)
  }
  run(false)
  run(true)
})

test('a shared recursive record layout retains writes owned by its sibling allocation', () => {
  const inspectFamily = (connected: boolean) => {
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
        function allocate() { return { payload: null, callback: null, next: null }; }
        const item = allocate();
        item.payload = { value: 7 };
        item.callback = function () { console.log('called'); };
        const clone = { payload: null, callback: null, next: null };
        let cell = clone;
        ${connected ? 'cell = item; item.next = clone;' : ''}
        console.log(item.payload.value, cell === clone);
        item.callback();
      `
        ]
      ])
    })
    const layouts = [...result.graph.operations.values()].flatMap((operation) =>
      operation.family === 'allocation' &&
      result.textOfNode(nodeOfOperation(operation.id)) === '{ payload: null, callback: null, next: null }'
        ? [operation.results[0]!.type]
        : []
    )
    assert.equal(layouts.length, 2)
    if (connected)
      assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
    return {
      layouts,
      fields: layouts.map((id) => {
        const shape = result.graph.structuralTypes.get(id)?.shape
        assert.ok(shape?.kind === 'object')
        return shape.members.map((member) => result.graph.structuralTypes.get(member.type)?.shape)
      })
    }
  }
  const connected = inspectFamily(true)
  assert.equal(connected.layouts[0], connected.layouts[1])
  assert.deepEqual(
    connected.fields[0]?.map((shape) => shape?.kind),
    ['union', 'union', 'union']
  )
  const disjoint = inspectFamily(false)
  assert.notEqual(disjoint.layouts[0], disjoint.layouts[1])
  assert.deepEqual(
    disjoint.fields[1],
    Array.from({ length: 3 }, () => ({ kind: 'primitive', primitive: 'null' }))
  )
})

test('a transient record view recovers only its exact original data declarations', () => {
  const { checker, flow, access } = inspect(
    `const record = { payload: null, route: null };
     const foreign = { payload: null, route: null };
     void record.payload;
     void foreign.payload;`,
    'js'
  )
  const source = access('record.payload')
  const original = checker.getTypeAtLocation(source.expression)
  const own = original.getProperty('payload')!
  const foreign = checker.getSymbolAtLocation(access('foreign.payload').name)!
  const view: ts.Symbol = Object.assign(Object.create(own) as ts.Symbol, {
    declarations: undefined,
    valueDeclaration: undefined
  })
  const projected: ts.Type = Object.assign(Object.create(original) as ts.Type, {
    getProperties: () => [view, original.getProperty('route')!]
  })
  const projectedChecker: ts.TypeChecker = Object.assign(Object.create(checker) as ts.TypeChecker, {
    getTypeOfSymbol: (member: ts.Symbol) => checker.getTypeOfSymbol(member === view ? own : member)
  })
  const owners = recordStorageFamilies(projectedChecker, flow, emptyParameterBindingCensus)
  const proof = owners.originalDataMembersOf(projected)
  assert.ok(proof)
  assert.equal(proof.members.get(view)?.declarations?.[0], own.declarations?.[0])

  const foreignView: ts.Symbol = Object.assign(Object.create(own) as ts.Symbol, { declarations: foreign.declarations })
  const conflicting: ts.Type = Object.assign(Object.create(original) as ts.Type, {
    getProperties: () => [foreignView, original.getProperty('route')!]
  })
  assert.equal(owners.originalDataMembersOf(conflicting), null)
})

test('reading a recursive field first retains the original allocation and both slot layouts', () => {
  for (const readFirst of [true, false]) {
    const { checker, mapper, table, ledger, access } = inspect(
      `function allocate() { return { payload: null, route: null }; }
       const item = allocate();
       item.payload = { owner: item };
       item.route = { owner: item };
       console.log(item.payload === null);`,
      'js'
    )
    const write = access('item.payload')
    const field = checker.getSymbolAtLocation(write.name)?.valueDeclaration
    assert.ok(field && ts.isPropertyAssignment(field) && ts.isObjectLiteralExpression(field.parent))
    const allocation = field.parent
    const capture = <T>(work: () => T): T => ledger.capture(work, () => true).value
    const earlyRead = readFirst ? capture(() => mapper.typeAt(write)) : null
    const type = capture(() => mapper.typeAt(allocation))
    const shape = table.get(type).shape
    assert.equal(shape.kind, 'object')
    for (const key of ['payload', 'route']) {
      const member: StructuralMember | undefined = shape.members.find((one) => one.key.kind === 'string' && one.key.value === key)
      assert.ok(member)
      const slot: StructuralShape = table.get(member.type).shape
      assert.equal(slot.kind, 'union')
      assert.equal(slot.members.length, 2)
      const arms = slot.members.map((arm) => table.get(arm).shape)
      assert.ok(arms.some((arm) => arm.kind === 'primitive' && arm.primitive === 'null'))
      assert.ok(
        arms.some(
          (arm) =>
            arm.kind === 'object' &&
            arm.members.some((back) => back.key.kind === 'string' && back.key.value === 'owner' && back.type === type)
        )
      )
      if (key === 'payload' && earlyRead) assert.equal(member.type, earlyRead)
    }
  }
})

test('cascaded and factory writes size an inferred null slot only when every owned payload is known', () => {
  const check = (stores: string, restore = '') => {
    const { checker, mapper, flow, ledger, access, members } = inspect(
      `function makePayload() { return { marker: 7 }; }
      function join() {
        let pending = null
        const node = { next: null, stamp: true }
        expose(node)
        ${stores}
        ${restore}
      }
      join()`,
      'js',
      'declare function sample(): number'
    )
    const write = access('node.next')
    const symbol = checker.getSymbolAtLocation(write.name)!
    const declaration = symbol.valueDeclaration!
    assert.ok(ts.isPropertyAssignment(declaration) && ts.isObjectLiteralExpression(declaration.parent))
    const root = declaration.parent
    const session = sourceValueSessionOf(checker, flow)
    assert.equal(ledger.capture(() => session.memberValuesOf(root, 'next')).value, null)
    const floor = mapper.typeOf(checker.getTypeOfSymbolAtLocation(symbol, root))
    const layout = ledger.capture(() => mapper.mutableFieldStorageTypeOf(symbol, floor)).value
    return layout === null ? null : members(layout)
  }
  const cascade = 'node.next = pending = node'
  const factory = 'node.next = makePayload(); node.next = sample()'
  const restore = 'if (Math.random() < 0.5) node.next = unknown()'
  assert.deepEqual(check(cascade), ['null', 'object'])
  assert.deepEqual(check(factory), ['null', 'number', 'object'])
  assert.equal(check(cascade, restore), null)
  assert.equal(check(factory, restore), null)
})

test('a private factory instance keeps its field values in a closed caller frame', () => {
  const check = (callerUse: string, calleeUse = '') => {
    const { checker, flow, ledger, access } = inspect(
      `function makeHook() { return { memoizedState: null, queue: null }; }
       let state = makeHook();
       state.memoizedState = 42;
       state.queue = { pending: null };
       let effect = makeHook();
       effect.memoizedState = { effect: true };
       function rerender(hook) {
         const queue = hook.queue;
         if (queue === null) throw Error();
         ${calleeUse}
         return hook.memoizedState;
       }
       ${callerUse}
       rerender(state);`,
      'js',
      'declare function escape(value: unknown): void'
    )
    const call = flow.calls.find(({ call }) => call.getText() === 'rerender(state)')?.call
    assert.ok(call)
    const session = sourceValueSessionOf(checker, flow)
    const texts = (expression: ts.Expression) => {
      const { value } = ledger.capture(
        () => session.valuesOf(expression),
        () => true
      )
      return value?.map((source) => source.getText()).sort()
    }
    return { returned: texts(call), storage: texts(access('hook.memoizedState', (read) => ts.isReturnStatement(read.parent))) }
  }
  assert.deepEqual(check(''), { returned: ['42'], storage: ['42', 'null', '{ effect: true }'] })
  const aliased = check('const alias = state; alias.memoizedState = { aliased: true };').returned
  assert.ok(aliased === undefined || aliased.includes('{ aliased: true }'))
  for (const escaped of [check('escape(state);').returned, check('', 'escape(arguments[0]);').returned]) {
    assert.equal(escaped, undefined)
  }
})

test('a numeric action cannot send a linked field value into an indirect call', () => {
  const check = (allowMathMin: boolean, replacement = '', action = 'Math.min(60, Math.max(1, 25 + -1))') => {
    const { checker, flow, ledger, access } = inspect(
      `let cursor = null, first = null, lastEffect = null;
       function mountHook() {
         const hook = { memoizedState: null, queue: null, next: null };
         if (cursor === null) first = cursor = hook;
         else cursor = cursor.next = hook;
         return cursor;
       }
       function addEffect() {
         const effect = { next: null };
         const previous = lastEffect;
         if (previous === null) lastEffect = effect.next = effect;
         else {
           const saved = previous.next;
           previous.next = effect;
           effect.next = saved;
           lastEffect = effect;
         }
         return effect;
       }
       function mountEffect() { mountHook().memoizedState = addEffect(); }
       function mountState() {
         const hook = mountHook();
         hook.memoizedState = 25;
         hook.queue = { action: ${action} };
       }
       function rerender(hook) {
         const queue = hook.queue;
         if (queue === null) throw Error();
         return applyAction(hook.memoizedState, queue.action);
       }
       function applyAction(state, action) {
         return typeof action === 'function' ? action(state) : action;
       }
       ${replacement}
       mountState();
       mountEffect();
       escape(rerender(first));`,
      'js',
      'declare function escape(value: unknown): void'
    )
    const receiver = access('effect.next').expression
    assert.ok(ts.isIdentifier(receiver))
    const binding = flow.targetOf(receiver)?.declaration
    assert.ok(binding && ts.isVariableDeclaration(binding) && binding.initializer)
    const root = binding.initializer
    const session = sourceValueSessionOf(checker, flow)
    const { value } = ledger.capture(
      () => session.memberStorageValuesOf(root, 'next'),
      (requirement) => allowMathMin || requirement.intrinsic !== 'Math' || requirement.member !== 'min'
    )
    return value?.map((source) => source.getText()).sort()
  }
  assert.deepEqual(check(true), ['null', '{ next: null }'])
  assert.deepEqual(check(true, '', 'Math.ceil((Date.now() - 0) / 1000)'), ['null', '{ next: null }'])
  assert.equal(check(false), undefined)
  assert.equal(check(true, 'const Math = { min: () => (value) => escape(value), max: () => 1 };'), undefined)
})

test('a numeric Math action eliminates the impossible callable arm before native emission', () => {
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
         function applyAction(state, action) {
           return typeof action === 'function' ? action(state) : action;
         }
         console.log(applyAction({ payload: 123 }, Math.min(60, Math.max(1, 25 + -1))));`
      ]
    ])
  })
  assert.deepEqual(result.diagnostics.diagnostics, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.ok(result.source)
})

test('a same-slot relay proves its descriptor independently of recursive values', () => {
  const check = (replacement: string) => {
    const { checker, flow, ledger, access } = inspect(
      `function repeat(saved) {
         const ring = { next: null };
         ring.next = sample();
         ${replacement}
         saved = ring.next;
         ring.next = saved;
       }
       repeat(0);`,
      'js',
      'declare function sample(): number'
    )
    const store = access(
      'ring.next',
      (read) => ts.isBinaryExpression(read.parent) && read.parent.left === read && ts.isIdentifier(read.parent.right)
    ).parent
    assert.ok(ts.isBinaryExpression(store) && ts.isPropertyAccessExpression(store.left) && ts.isIdentifier(store.left.expression))
    const declaration = flow.targetOf(store.left.expression)?.declaration
    assert.ok(
      declaration &&
        ts.isVariableDeclaration(declaration) &&
        declaration.initializer &&
        ts.isObjectLiteralExpression(declaration.initializer)
    )
    const root = declaration.initializer
    const session = sourceValueSessionOf(checker, flow)
    const read = access('ring.next', (node) => ts.isBinaryExpression(node.parent) && node.parent.right === node)
    return ledger.capture(
      () => ({
        values: session.memberStorageValuesOf(root, 'next'),
        descriptorWithValues: session.ordinaryNamedDataReadRootsOf(read, true),
        sameSlot: session.readsOriginalOwnSlotOf(store.right, root, 'next')
      }),
      () => true
    ).value
  }
  assert.deepEqual(check(''), { values: null, descriptorWithValues: null, sameSlot: true })
  assert.equal(check("Object.defineProperty(ring, 'next', { get() { return 73; } });").sameSlot, false)
})

test('division and remainder preserve a linked record when its numeric coercion is ordinary', () => {
  const check = (conversion: string, allowPrototype = true) => {
    const { checker, flow, ledger, access } = inspect(
      `function format(seconds) {
         expose(seconds / 60);
         expose(seconds % 60);
       }
       const ring = { next: null ${conversion} };
       ring.next = ring;
       format(Math.random() > 0.5 ? ring : 25);
       const saved = ring.next;
       ring.next = saved;`,
      'js',
      'declare function expose(value: unknown): void'
    )
    const receiver = access('ring.next').expression
    assert.ok(ts.isIdentifier(receiver))
    const binding = flow.targetOf(receiver)?.declaration
    assert.ok(binding && ts.isVariableDeclaration(binding) && binding.initializer)
    const root = binding.initializer
    const session = sourceValueSessionOf(checker, flow)
    return ledger.capture(
      () => session.memberStorageValuesOf(root, 'next'),
      (requirement) => allowPrototype || requirement.intrinsic !== 'Object' || !requirement.prototypeKeys?.names?.includes('valueOf')
    ).value
  }
  assert.equal(check('')?.length, 2)
  assert.equal(check(', valueOf() { expose(this); return 1; }'), null)
  assert.equal(check('', false), null)
})

test('stock Math min and max coerce any argument position without publishing an ordinary record', () => {
  const check = (observation: string, coercion = '', rejectsMax = false) => {
    const { checker, flow, ledger, access } = inspect(
      `function repeat(saved) {
         const ring = { next: null ${coercion} };
         ring.next = ring;
         ${observation};
         saved = ring.next;
         ring.next = saved;
       }
       repeat(0);`,
      'js',
      'declare function expose(value: unknown): void'
    )
    const store = access(
      'ring.next',
      (read) =>
        ts.isBinaryExpression(read.parent) &&
        read.parent.left === read &&
        ts.isIdentifier(read.parent.right) &&
        read.parent.right.text === 'saved'
    ).parent
    assert.ok(ts.isBinaryExpression(store) && ts.isPropertyAccessExpression(store.left) && ts.isIdentifier(store.left.expression))
    const binding = flow.targetOf(store.left.expression)?.declaration
    assert.ok(binding && ts.isVariableDeclaration(binding) && binding.initializer && ts.isObjectLiteralExpression(binding.initializer))
    const root = binding.initializer
    const session = sourceValueSessionOf(checker, flow)
    return ledger.capture(
      () => session.readsOriginalOwnSlotOf(store.right, root, 'next'),
      (receipt) => !rejectsMax || receipt.intrinsic !== 'Math' || receipt.member !== 'max'
    ).value
  }
  assert.equal(check('Math.min(ring)'), true)
  assert.equal(check('Math.max(1, ring)'), true)
  assert.equal(check('Math.min(20, Math.max(1, ring))'), true)
  assert.equal(check('Math.max(1, ring)', ', valueOf() { expose(this); return 1; }'), false)
  assert.equal(check('Math.max = (_, value) => { expose(value); return 1; }; Math.max(1, ring)', '', true), false)
})

test('a literal assigned to an inferred parameter retains its recursive data slot', () => {
  const check = (annotation: string) => {
    const { checker, mapper, flow, ledger, access, members } = inspect(
      `${annotation}
       function append(tag) {
         tag = { stamp: tag, next: null };
         expose(tag);
         return tag.next = tag;
       }
       append(1);`,
      'js'
    )
    const write = access('tag.next')
    const parameter = flow.targetOf(write.expression)?.declaration
    assert.ok(parameter && ts.isParameter(parameter))
    const root = flow
      .writesToDeclaration(parameter)
      .find((candidate) => candidate.value && ts.isObjectLiteralExpression(candidate.value))?.value
    assert.ok(root && ts.isObjectLiteralExpression(root))
    const symbol = checker.getPropertyOfType(checker.getTypeAtLocation(root), 'next')
    assert.ok(symbol)
    const session = sourceValueSessionOf(checker, flow)
    assert.equal(ledger.capture(() => session.memberValuesOf(root, 'next')).value, null)
    const floor = mapper.typeOf(checker.getTypeOfSymbolAtLocation(symbol, root))
    const layout = ledger.capture(() => mapper.mutableFieldStorageTypeOf(symbol, floor)).value
    return layout === null ? null : members(layout)
  }
  assert.deepEqual(check(''), ['null', 'object'])
  assert.equal(check('/** @param {*} tag */'), null)
})

test('an inferred data slot retains a closed named Function value', () => {
  const check = (replacement: string) => {
    const { checker, mapper, flow, ledger, access, members } = inspect(
      `function reducer() { return 7; }
       const owner = { slot: null };
       ${replacement}
       owner.slot = reducer;`,
      'js'
    )
    const store = access('owner.slot')
    const symbol = checker.getSymbolAtLocation(store.name)!
    const declaration = symbol.valueDeclaration!
    assert.ok(ts.isPropertyAssignment(declaration) && ts.isObjectLiteralExpression(declaration.parent))
    const root = declaration.parent
    const session = sourceValueSessionOf(checker, flow)
    const values = ledger.capture(() => session.memberValuesOf(root, 'slot')).value
    assert.ok(values?.some(ts.isFunctionDeclaration))
    const floor = mapper.typeOf(checker.getTypeOfSymbolAtLocation(symbol, root))
    const layout = ledger.capture(() => mapper.mutableFieldStorageTypeOf(symbol, floor)).value
    return layout === null ? null : members(layout)
  }
  assert.deepEqual(check(''), ['null', 'signature'])
  assert.equal(check('reducer = () => 1;'), null)
})

test('a saved callback Get and a first guarded reset nominate the same ordinary slot', () => {
  const check = (condition: string, beforeWrite = '') => {
    const { flow, access } = inspect(
      `function handler() { return 7; }
       function run() {
         const task = { callback: handler };
         const callback = task.callback;
         if (${condition}) {
           ${beforeWrite}
           task.callback = null;
           return callback();
         }
       }
       run();`,
      'js'
    )
    const read = access('task.callback', (node) => ts.isVariableDeclaration(node.parent))
    const write = access('task.callback', (node) => ts.isBinaryExpression(node.parent))
    return [read, write].map((node) => adjacentDataPropertyReplacementOf(flow, node))
  }
  assert.deepEqual(check('"function" === typeof callback'), [true, true])
  assert.deepEqual(check('"function" === typeof handler'), [false, false])
  assert.deepEqual(check('"function" === typeof callback', 'handler();'), [false, false])
})

test('a writable field retries a cached layout that cites an abandoned anchor', () => {
  const { checker, flow, mapper, table, access, ledger } = inspect(
    `const row = { slot: null };
    row.slot = { value: 1 };
    row.slot;`,
    'js'
  )
  const write = access('row.slot')
  const slot = checker.getSymbolAtLocation(write.name)!
  const floor = mapper.typeOf(checker.getNullType())
  const attempt = table.watermark()
  let value = table.anchor('recursive-slot-value').id
  const mutable = createMutableFieldResolver(checker, table, flow, mapper.typeOf, (node) =>
    ts.isObjectLiteralExpression(node) ? value : mapper.typeAt(node)
  )
  const read = () => ledger.capture(() => mutable.storageTypeOf(slot, floor)).value
  const cached = read()
  assert.ok(cached)
  assert.equal(table.reusable(cached), true)
  table.abandon(value)
  table.releaseCitingAbandonedSince(attempt)
  assert.equal(table.reusable(cached), false)
  value = table.anchor('recursive-slot-value').id
  table.complete(value, { kind: 'object', members: [], membersDropped: false, index: [] })
  const recovered = read()
  assert.ok(recovered)
  assert.notEqual(recovered, cached)
  assert.equal(table.reusable(recovered), true)
})

test('a sealed inferred slot can retain a recursive literal before its layout is complete', () => {
  const { checker, flow, mapper, table, access, ledger } = inspect(
    `function create(value) { return { slot: value }; }
     const row = create(null);
     row.slot = { value: 1 };
     void row.slot;`,
    'js'
  )
  const slot = checker.getSymbolAtLocation(access('row.slot').name)!
  const floor = mapper.typeOf(checker.getTypeOfSymbol(slot))
  const mark = table.watermark()
  const recursive = table.anchor('recursive-inferred-slot').id
  const mutable = createMutableFieldResolver(checker, table, flow, mapper.typeOf, (node) =>
    ts.isObjectLiteralExpression(node) ? recursive : mapper.typeAt(node)
  )
  const storage = ledger.capture(() => mutable.storageTypeOf(slot, floor)).value
  assert.ok(storage)
  const shape = table.get(storage).shape
  assert.ok(shape.kind === 'union' && shape.members.includes(recursive))
  assert.ok(!shape.members.includes(floor))
  table.abandon(recursive)
  table.releaseCitingAbandonedSince(mark)
  assert.equal(table.reusable(storage), false)
})

test('a local writer can retry after an interrupted recursive layout', () => {
  const { checker, flow, mapper, table, access } = inspect(
    `function queue(test) {
      let head = null;
      if (test) head = { value: 1 };
      return head;
    }
    queue(true).value;`,
    'js'
  )
  const file = access('queue(true).value').getSourceFile()
  const declaration = file.statements.find(ts.isFunctionDeclaration)?.body?.statements.find(ts.isVariableStatement)?.declarationList
    .declarations[0]
  assert.ok(declaration)
  const interrupted = new Error('test interruption')
  let value = table.anchor('recursive-local-value').id
  let interrupt = true
  const resolver = createLocalUnionResolver(
    checker,
    table,
    { ...emptyParameterBindingCensus, unionArmsAt: () => [checker.getNullType(), checker.getNumberType()] },
    flow,
    (node) => {
      if (!ts.isObjectLiteralExpression(node)) return mapper.typeAt(node)
      if (interrupt) throw interrupted
      return value
    }
  )
  assert.throws(
    () => resolver.typeAt(declaration),
    (error) => error === interrupted
  )
  interrupt = false
  const cached = resolver.typeAt(declaration)
  assert.ok(cached)
  table.abandon(value)
  value = table.anchor('recursive-local-value').id
  table.complete(value, { kind: 'object', members: [], membersDropped: false, index: [] })
  const retried = resolver.typeAt(declaration)
  assert.ok(retried)
  assert.notEqual(retried, cached)
  assert.equal(table.reusable(retried), true)
})

test('a census-backed local union uses the sequenced value of a chained writer', () => {
  const check = (override: string) => {
    const { checker, mapper, table, flow, access } = inspect(
      `
      function queue(flag) {
        var first = null, last = null, scratch = 0;
        const broad = { foreign: true };
        if (flag) {
          scratch = { stamp: 1 };
          ${override}
          first = last = scratch;
        }
        return { first, last, broad };
      }
      queue(true).first;`,
      'js'
    )
    const file = access('queue(true).first').getSourceFile()
    let first: ts.VariableDeclaration | undefined
    let broad: ts.ObjectLiteralExpression | undefined
    const visit = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && node.name.getText() === 'first') first = node
      if (ts.isObjectLiteralExpression(node) && node.getText() === '{ foreign: true }') broad = node
      ts.forEachChild(node, visit)
    }
    visit(file)
    assert.ok(first && broad)
    const wide = mapper.typeAt(broad)
    const resolver = createLocalUnionResolver(
      checker,
      table,
      { ...emptyParameterBindingCensus, unionArmsAt: () => [checker.getNullType(), checker.getTypeAtLocation(broad!)] },
      flow,
      (node) => (node.getText() === 'last = scratch' ? wide : mapper.typeAt(node))
    )
    const type = resolver.typeAt(first)
    assert.ok(type)
    const joined = table.get(type).shape
    assert.equal(joined.kind, 'union')
    return joined.members
      .map((member) => table.get(member).shape)
      .flatMap((shape) => (shape.kind === 'object' ? shape.members.flatMap(({ key }) => (key.kind === 'string' ? [key.value] : [])) : []))
  }
  assert.deepEqual(check(''), ['stamp'])
  assert.deepEqual(check('if (Math.random() < 0.5) scratch = broad;'), ['foreign'])
})

test('a closed constructor field retains an absent read and each native stored value', () => {
  const { checker, mapper, flow, ledger, access, members } = inspect(
    `function Owner() { this.state = null }
    const owner = new Owner()
    const empty = {}
    owner.state = empty["missing"]
    owner.state = { marker: 1 }`,
    'js'
  )
  const receiver = access('owner.state').expression
  const session = sourceValueSessionOf(checker, flow)
  const root = ledger.capture(() => session.valuesOf(receiver)).value?.[0]
  assert.ok(root && ts.isNewExpression(root))
  const slot = checker.getPropertyOfType(checker.getTypeAtLocation(root), 'state')
  assert.ok(slot)
  const actual = ledger.capture(() => session.memberValuesOf(root, 'state')).value
  assert.ok(actual?.some((value) => ts.isVoidExpression(value) && (value.flags & ts.NodeFlags.Synthesized) !== 0))
  const floor = mapper.typeOf(checker.getTypeOfSymbolAtLocation(slot, root))
  const held = ledger.capture(() => mapper.mutableFieldStorageTypeOf(slot, floor)).value
  assert.ok(held)
  assert.deepEqual(members(held), ['null', 'object', 'undefined'])
})

test('an actual write through structural aliases broadens the original data cell and every alias read', () => {
  const { mapper, checker, ledger, field, access, members } = inspect(`
    class Origin { shown = 'initial'; }
    const original = new Origin();
    const view: { shown: string | number } = original;
    const chain: { shown: string | number } = view;
    chain.shown = 42;
    original.shown; view.shown; chain.shown;
  `)
  const declaration = field('Origin')
  const symbol = checker.getSymbolAtLocation(declaration.name)!
  const floor = mapper.typeOf(checker.getTypeOfSymbolAtLocation(symbol, declaration))
  const held = ledger.capture(() => mapper.mutableFieldStorageTypeOf(symbol, floor)).value
  assert.ok(held)
  assert.deepEqual(members(held), ['number', 'string'])
  for (const name of ['original', 'view', 'chain'])
    assert.deepEqual(members(ledger.capture(() => mapper.typeAt(access(`${name}.shown`))).value), ['number', 'string'], name)
})

test('erased literal keys still nominate the exact data slot and its actual writer', () => {
  const { mapper, checker, ledger, field, access, members } = inspect(`
    class Origin { shown = 'initial'; }
    const original = new Origin();
    const view: { shown: string | number } = original;
    view['shown' as 'shown'] = 42;
    original.shown;
  `)
  const declaration = field('Origin')
  const symbol = checker.getSymbolAtLocation(declaration.name)!
  const storage = ledger.capture(() =>
    mapper.mutableFieldStorageTypeOf(symbol, mapper.typeOf(checker.getTypeOfSymbolAtLocation(symbol, declaration)))
  ).value
  assert.ok(storage)
  assert.deepEqual(members(storage), ['number', 'string'])
  assert.deepEqual(members(ledger.capture(() => mapper.typeAt(access('original.shown'))).value), ['number', 'string'])
})

test('a parameter-property read stays with its existing declaration authority without a new origin query', () => {
  const { mapper, access } = inspect(`
    class Origin { constructor(public shown: string) {} }
    const original = new Origin('initial');
    const view: { shown: string } = original;
    view.shown = 'changed';
    original.shown;
  `)
  assert.equal(mapper.mutableFieldReadTypeAt(access('original.shown')), null)
})

test('a wider public view alone never invents a writer or broadens unrelated class slots', () => {
  const { mapper, checker, ledger, field, access, members } = inspect(`
    class Origin { shown = 'initial'; }
    class Other { shown = 'other'; }
    const original = new Origin();
    const unrelated = new Other();
    const view: { shown: string | number } = original;
    view.shown; unrelated.shown;
  `)
  for (const owner of ['Origin', 'Other']) {
    const declaration = field(owner)
    const symbol = checker.getSymbolAtLocation(declaration.name)!
    const floor = mapper.typeOf(checker.getTypeOfSymbolAtLocation(symbol, declaration))
    assert.equal(ledger.capture(() => mapper.mutableFieldStorageTypeOf(symbol, floor)).value, null)
  }
  assert.deepEqual(members(mapper.typeAt(access('unrelated.shown'))), ['string'])
  assert.deepEqual(members(mapper.typeAt(access('view.shown'))), ['number', 'string'])
})

test('closed generic allocation copies use their instantiated field floor for actual alias writes', () => {
  const { mapper, table, ledger, access } = inspect(`
    class Cell<T> { items: T[] = []; }
    const original = new Cell<string>();
    const unrelated = new Cell<boolean>();
    const view: { items: string[] | number[] } = original;
    view.items = [42];
    original.items; unrelated.items;
  `)
  const widened = ledger.capture(() => mapper.mutableFieldReadTypeAt(access('original.items'))).value
  assert.ok(widened)
  const shape = table.get(widened).shape
  assert.equal(shape.kind, 'union')
  if (shape.kind !== 'union') return
  const elements = shape.members.map((member) => {
    const array = table.get(member).shape
    assert.equal(array.kind, 'array')
    const element = table.get(array.element).shape
    return element.kind === 'primitive' ? element.primitive : element.kind
  })
  assert.deepEqual([...new Set(elements)].sort(), ['number', 'string'])
  assert.equal(ledger.capture(() => mapper.mutableFieldReadTypeAt(access('unrelated.items'))).value, null)
})

test('a source root still containing a foreign generic array is refused before its field type is interned', () => {
  const { checker, mapper, table, flow, ledger, access } = inspect(`
    class Cursor<T> {
      items: T[] = [];
      constructor(items: T[]) { this.items = items; }
    }
    function create<T>(items: T[]) {
      const cursor = new Cursor<T>(items);
      cursor.items;
      return cursor;
    }
    create<string>(['one']);
  `)
  const nominated: string[] = []
  const resolver = createMutableFieldResolver(
    checker,
    table,
    flow,
    (type) => {
      nominated.push(checker.typeToString(type))
      return mapper.typeOf(type)
    },
    mapper.typeAt
  )
  assert.equal(ledger.capture(() => resolver.readTypeAt(access('cursor.items'))).value, null)
  assert.deepEqual(nominated, [])
})

test('an opaque mutation withdraws the closed source slot family', () => {
  const { mapper, checker, ledger, field } = inspect(`
    class Origin { shown = 'initial'; }
    const original = new Origin();
    const view: { shown: string | number } = original;
    view.shown = 42;
    declare function mutate(value: unknown): void;
    mutate(view);
  `)
  const declaration = field('Origin')
  const symbol = checker.getSymbolAtLocation(declaration.name)!
  const floor = mapper.typeOf(checker.getTypeOfSymbolAtLocation(symbol, declaration))
  assert.equal(ledger.capture(() => mapper.mutableFieldStorageTypeOf(symbol, floor)).value, null)
})

test('native recursive slot storage retains source writes that depend on intrinsic receipts', () => {
  const entry = resolve('test/runtime/js-field-seeded-null-holds-every-later-write.runtime.js')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    javaScriptSources: true,
    closedScriptScope: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
let current = null;
function mount() {
  const hook = { slot: null, next: null };
  if (current === null) current = hook;
  else current = current.next = hook;
  return current;
}
const first = mount();
first.slot = { value: 3 };
const second = mount();
second.slot = 'abc';
if (first.slot.value !== 3 || second.slot !== 'abc' || first.next !== second) throw new Error('recursive slot storage');`
      ]
    ])
  })
  assert.deepEqual(result.diagnostics.diagnostics, [])
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
})

test('one literal anchors every checker view of an inferred recursive record slot', () => {
  const entry = resolve('test/runtime/js-field-seeded-null-holds-every-later-write.runtime.js')
  const run = (later = '') =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
      export {};
      function copy(root, input) {
        let current = null, first = null, index = 0;
        do {
          var lane = input[index++] & 15, skip = lane !== 0;
          if (skip) {
            null !== current && (current = current.next = {lane: 0, tag: 1, next: null});
          } else
            (skip = {lane, tag: 1, next: null}),
            null === current ? (first = current = skip) : (current = current.next = skip);
        } while (index < input.length);
        root.queue.first = first;
        root.queue.last = current;
      }
      const root = {queue: {first: null, last: null}};
      copy(root, [0, 1, 0]);
      console.log(root.queue.first.next.tag);
      ${later}`
        ]
      ])
    })
  const result = run()
  assert.deepEqual(result.diagnostics.diagnostics, [])
  assert.deepEqual(
    result.refusals.filter(
      (refusal) => refusal.key.includes('native-field-view') || (refusal.key.startsWith('conversion:') && refusal.key.endsWith('->null'))
    ),
    []
  )
  const escaped = run('opaque(root);')
  assert.deepEqual(
    escaped.refusals.filter(
      (refusal) => refusal.key.includes('native-field-view') || (refusal.key.startsWith('conversion:') && refusal.key.endsWith('->null'))
    ),
    []
  )
  const laterUnknownStore = run('root.queue.last.next = opaque();')
  assert.equal(laterUnknownStore.source, null)
  assert.ok(laterUnknownStore.diagnostics.diagnostics.some((d) => d.message.includes('inferred null field has an unrepresentable writer')))
})

test('a shorthand member shares the recursive record carrier of an inferred action node', () => {
  const entry = resolve('test/runtime/js-field-seeded-null-holds-every-later-write.runtime.js')
  const check = (construction: string, extra = '') =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          function append(queue, payload) {
            const actionNode = { ${construction}, next: null };
            const tail = queue.pending;
            tail === null
              ? (actionNode.next = queue.pending = actionNode)
              : ((actionNode.next = tail.next), (queue.pending = tail.next = actionNode));
          }
          function observe(queue) { return queue.pending?.next?.payload; }
          const queue = { pending: null };
          console.log(observe(queue));
          append(queue, 7);
          append(queue, 9);
          ${extra}
          console.log(observe(queue));`
        ]
      ])
    })
  for (const construction of ['payload', 'payload: payload']) {
    const result = check(construction)
    assert.ok(result.source, JSON.stringify([...result.refusals, ...result.emissionRefusals]))
  }
  const opaque = check('payload', "queue.pending.next = JSON.parse('{}');")
  assert.equal(opaque.source, null)
})

test('a chained null reset isolates native link writes from an earlier queue receiver', () => {
  const entry = resolve('test/runtime/js-field-seeded-null-holds-every-later-write.runtime.js')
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
      function copy(root, input) {
        if (root.alternate !== null) {
          var current = root.alternate;
          current = current.queue;
          current.marker;
        }
        if (input.length !== 0) {
          var first = null, last = null, n = 0;
          current = first = last = null;
          do {
            var lane = input[n++] & 15, skip = lane !== 0;
            if (skip) {
              null !== current && (current = current.next = {lane: 0, tag: 1, next: null});
            } else {
              const cloned = {lane: lane, tag: 1, next: null};
              null === current ? (first = current = cloned) : (current = current.next = cloned);
            }
          } while (n < input.length);
          root.queue.first = first;
          root.queue.last = current;
        }
      }
      const root = {alternate: {queue: {marker: "outside"}}, queue: {first: null, last: null}};
      copy(root, [0, 1, 0]);
      if (root.queue.first.next.tag !== 1) throw Error("wrong link");`
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  const receivers = (result.irBodies ?? []).flatMap((body) =>
    [...body.blocks.values()].flatMap((block) =>
      block.operations.flatMap((operation) => {
        if (operation.kind !== 'set' || !operation.lineage) return []
        const source = result.graph.operations.get(operationOfResult(operation.lineage))
        return source?.operands.some(
          (operand) => operand.role === 'key' && operand.source.kind === 'constant' && operand.source.text === 'next'
        )
          ? [operation.receiver.representation]
          : []
      })
    )
  )
  assert.equal(receivers.length, 2)
  assert.ok(receivers.every((receiver) => receiver.kind === 'native-record-ref' && receiver.ownership === 'shared-refcount'))
  assert.deepEqual(receivers[0], receivers[1])
})

test('a constructor-owned array read survives an erased cursor receiver', () => {
  const { mapper, table, ledger, access, checker } = inspect(
    `
      let next = null;
      function Node(value) { this.deletions = null; this.value = value; }
      function queueDeletion(owner, child) { owner.deletions = [child]; }
      function tail() { next = null; }
      const work = new Node(1);
      queueDeletion(work, new Node(3));
      function run(eligible, root, first, selecting) {
        root = root.active;
        if (selecting) var cursor = { start: 5, end: 7 };
        else cursor = null;
        let total = cursor ? cursor.start : 0;
        next = first;
        for (; next !== null; ) {
          root = next;
          if (eligible && ((cursor = root.deletions), null !== cursor))
            for (let i = 0; i < cursor.length; i++) total += cursor[i].value;
          tail();
        }
        return total;
      }
      run(true, { active: true }, work, true);
    `,
    'js'
  )
  const field = access('root.deletions')
  assert.ok(checker.getTypeAtLocation(field.expression).flags & ts.TypeFlags.Any)
  const exact = ledger.capture(() => mapper.mutableFieldReadTypeAt(field)).value
  assert.ok(exact)
  const shape = table.get(exact).shape
  assert.ok(shape.kind === 'union', JSON.stringify(shape))
  const arms = shape.members.map((arm) => table.get(arm).shape)
  assert.ok(arms.some((arm) => arm.kind === 'array'))
  assert.ok(arms.some((arm) => arm.kind === 'primitive' && arm.primitive === 'null'))
  assert.ok(arms.every((arm) => arm.kind === 'array' || (arm.kind === 'primitive' && arm.primitive === 'null')))
})

test('a kept callable identity with no entry does not require unused alias stores to fit native storage', () => {
  const entry = resolve('test/runtime/js-field-seeded-null-holds-every-later-write.runtime.js')
  const check = (execute: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: resolve('test/runtime/tsconfig.json'),
      javaScriptSources: true,
      statedModuleSet: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
            export {};
            function make() { return { slot: null }; }
            const callbacks = {
              idle: function idle() {
                const store = make();
                store.slot = { count: 3 };
                return store.slot.count;
              }
            };
            const live = make();
            live.slot = 1;
            if (callbacks.idle.name !== 'idle' || live.slot !== 1) throw Error('identity or slot');
            ${execute}`
        ]
      ])
    })
  const dormant = check('')
  assert.ok(dormant.source, JSON.stringify(dormant.emissionRefusals))
  const idle = dormant.irBodies?.find((body) => body.functionName === 'idle')
  assert.ok(idle)
  assert.equal(idle.blocks.get(idle.entry)?.terminator.kind, 'unreachable')
  const entered = check("if (callbacks.idle() !== 3) throw Error('entry');")
  assert.ok(entered.source, JSON.stringify(entered.emissionRefusals))
  const active = entered.irBodies?.find((body) => body.functionName === 'idle')
  assert.ok(active)
  assert.notEqual(active.blocks.get(active.entry)?.terminator.kind, 'unreachable')
})

test('a populated bag retains writes to a field reached only through a closed alias', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    let cursor = null;
    function append() {
      const node = { state: null, next: null };
      if (cursor !== null) cursor.next = node;
      cursor = node;
      return node;
    }
    const head = append();
    const tail = append();
    head.state = [2];
    tail.state = [3];
    if (head.next !== tail || tail.state[0] !== 3 || tail.state[2] !== undefined) throw new Error('shared field');`
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
})

test('a mutable constructor payload relay keeps the original closed entry record', () => {
  const project = (extra: string) => {
    const { checker, table, mapper, flow, ledger, members, access } = inspect(
      `function Cell(input) { this.value = input }
       function store(input) { return new Cell(input) }
       function relay(input, failed) {
         if (failed) input = Error('rebind')
         return store(input)
       }
       const original = { value: 7 }
       relay(original, false)
       relay(null, true)
       ${extra}`,
      'js',
      'declare function escape(value: unknown): void'
    )
    const declaration = access('this.value')
      .getSourceFile()
      .statements.find(
        (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name?.text === 'relay'
      )
    assert.ok(declaration)
    const parameter = declaration.parameters[0]!
    const resolver = createMutableFieldResolver(checker, table, flow, mapper.typeOf, mapper.typeAt.bind(mapper), undefined, () => true)
    const result = ledger.capture(
      () => resolver.constructorStorageParameterTypeAt(parameter),
      () => true
    ).value
    return result ? members(result) : null
  }
  const closed = project('')
  assert.ok(closed?.includes('object'))
  assert.ok(closed?.includes('null'))
  assert.ok(!closed?.includes('any'))
  assert.equal(project('escape(relay)'), null)
})

test('a function constructor field retains records installed through instance aliases', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    function Owner() { this.first = null; }
    const owner = new Owner();
    let cursor = null;
    function append() {
      const node = { value: null, next: null };
      cursor === null ? (owner.first = cursor = node) : (cursor = cursor.next = node);
      return cursor;
    }
    const first = append();
    first.value = 7;
    const second = append();
    second.value = 9;
    if (owner.first !== first || first.next !== second) throw new Error('shared state');`
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
})

test('a discriminated field selects an ordinary constructed receiver without discarding real alternatives', () => {
  const shapeAt = (otherTag: number) => {
    const { access, mapper, members, ledger } = inspect(
      `function Cell(tag) { this.tag = tag; this.state = null }
       function Holder(actual) { this.payload = actual }
       function create(actual) { return new Holder(actual) }
       const first = new Cell(3)
       first.state = create(1)
       const second = new Cell(${otherTag})
       second.state = { payload: true }
       function read(cell) {
         switch (cell.tag) {
           case 3: return cell.state.payload
           default: return null
         }
       }
       read(Math.random() > 0.5 ? first : second)`,
      'js'
    )
    const point = ledger.capture(() => mapper.mutableFieldReadTypeAt(access('cell.state'))).value
    return point === null ? null : members(point)
  }
  assert.deepEqual(shapeAt(5), ['declared', 'null'])
  assert.notDeepEqual(shapeAt(3), ['declared', 'null'])
})

test('a modeled stack clear retains null alongside native field values', () => {
  const { checker, mapper, flow, ledger, access, members } = inspect(
    `var values = [], index = -1;
    function push(holder, value) { index++; values[index] = holder.current; holder.current = value }
    function pop(holder) { if (index >= 0) { holder.current = values[index]; values[index] = null; index-- } }
    const root = { current: 0 }, context = { current: 'namespace' };
    push(root, { nodeType: 9 });
    push(context, 'namespace');
    function unwind() { pop(root) }
    function consume(callback) { callback() }
    consume(unwind.bind(undefined));
    pop(context); pop(root);
    void root.current;`,
    'js'
  )
  const receiver = access('root.current').expression
  const session = sourceValueSessionOf(checker, flow)
  const root = ledger.capture(() => session.valuesOf(receiver)).value?.[0]
  assert.ok(root && ts.isObjectLiteralExpression(root))
  const slot = checker.getPropertyOfType(checker.getTypeAtLocation(root), 'current')
  assert.ok(slot)
  const actual = ledger.capture(() => session.memberValuesOf(root, 'current')).value
  assert.ok(actual?.some((value) => value.kind === ts.SyntaxKind.NullKeyword && (value.flags & ts.NodeFlags.Synthesized) !== 0))
  const floor = mapper.typeOf(checker.getTypeOfSymbolAtLocation(slot, root))
  const held = ledger.capture(() => mapper.mutableFieldStorageTypeOf(slot, floor)).value
  assert.ok(held)
  assert.deepEqual(members(held), ['null', 'number', 'object', 'string', 'undefined'])
})

test('a read-only own slot acquires its exact initialized physical storage', () => {
  const check = (annotation: string) => {
    const { checker, mapper, ledger, access, members } = inspect(
      `class Cache { count = 0 }
       ${annotation}
       function create(initial) { return { value: initial }; }
       const state = create(new Cache());
       void state.value;`,
      'js'
    )
    const slot = checker.getSymbolAtLocation(access('state.value').name)!
    const checkerType = checker.getTypeOfSymbol(slot)
    assert.ok((checkerType.flags & ts.TypeFlags.Any) !== 0)
    const storage = ledger.capture(() => mapper.mutableFieldStorageTypeOf(slot, mapper.typeOf(checkerType))).value
    return storage && members(storage)
  }
  assert.deepEqual(check(''), ['class-instance'])
  assert.equal(check('/** @param {any} initial */'), null)
})

test('a native module cell reads its fixed slots with no absent arm', () => {
  const { checker, mapper, ledger, table, flow, access, members } = inspect(
    `let cursor = null;
     function relay(value) { return value; }
     function read() {
       cursor = relay(Math.random() > 0.5 ? { next: 1 } : { next: 'text' });
       return cursor.next;
     }
     read();`,
    'js'
  )
  const get = access('cursor.next')
  const binding = flow.targetOf(get.expression)?.declaration
  assert.ok(binding && ts.isVariableDeclaration(binding))
  const source = sourceValueSessionOf(checker, flow)
  const roots = ledger.capture(
    () => source.ordinaryNamedDataReadRootsOf(get),
    () => true
  ).value
  assert.ok(roots?.length)
  const held = table.intern({
    kind: 'union',
    members: [mapper.typeOf(checker.getNullType()), ...roots.map(({ root }) => mapper.typeAt(root))]
  })
  const resolver = createMutableFieldResolver(
    checker,
    table,
    flow,
    mapper.typeOf,
    (node) => (node === get.expression ? held : mapper.typeAt(node)),
    undefined,
    () => true,
    undefined,
    (receiver) => (receiver === get.expression ? binding : null)
  )
  const selected = ledger.capture(
    () => resolver.ordinaryNamedDataReadAt(get),
    () => true
  ).value
  assert.ok(selected)
  assert.deepEqual(members(selected.type), ['number', 'string'])
  assert.deepEqual(selected.absent, [])
  const ownSlot = ledger.capture(
    () => source.ownSlotOf(get.expression, 'next', get),
    () => true
  ).value
  assert.ok(ownSlot)
  assert.deepEqual(
    ownSlot.roots.map(({ root }) => root),
    roots.map(({ root }) => root)
  )
})

test('ordinary union reads use exact native fields and authenticated missing array arms', () => {
  const { checker, mapper, ledger, table, flow, access, members } = inspect(
    `const record = { value: 1 }, array = [];
     const owner = Math.random() > 0.5 ? record : array;
     void owner.value;`,
    'js'
  )
  const get = access('owner.value')
  const resolver = createMutableFieldResolver(checker, table, flow, mapper.typeOf, mapper.typeAt.bind(mapper), undefined, () => true)
  const read = ledger.capture(
    () => resolver.ordinaryNamedDataReadAt(get),
    () => true
  ).value
  assert.ok(read)
  assert.deepEqual(members(read.type), ['number', 'undefined'])
  assert.deepEqual(read.absent.flatMap(members), ['array'])
  assert.equal(
    ledger.capture(
      () => resolver.ordinaryNamedDataReadAt(get),
      (requirement) => requirement.intrinsic !== 'Array'
    ).value,
    null
  )
})

test('ordinary union reads require sealed prototype absence for a primitive receiver arm', () => {
  const { checker, mapper, ledger, table, flow, access, members } = inspect(
    `const record = { value: 1 };
     const owner = Math.random() > 0.5 ? record : 5;
     void owner.value;`,
    'js'
  )
  const get = access('owner.value')
  const resolver = createMutableFieldResolver(checker, table, flow, mapper.typeOf, mapper.typeAt.bind(mapper), undefined, () => true)
  const proof = ledger.capture(
    () => resolver.ordinaryNamedDataReadAt(get),
    () => true
  )
  assert.ok(proof.value)
  assert.deepEqual(members(proof.value.type), ['number', 'undefined'])
  assert.equal(proof.value.absent.length, 1)
  assert.deepEqual(
    proof.requirements
      .filter(({ prototypeKeys }) => prototypeKeys?.names?.includes('value'))
      .map(({ intrinsic }) => intrinsic)
      .sort(),
    ['Number', 'Object']
  )

  const entry = resolve('test/runtime/typed-shared-view-preserves-field-aliases.runtime.js')
  for (const prototype of ['Number', 'Object']) {
    const mutated = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
       export {};
       ${prototype}.prototype.value = 2;
       const record = { value: 1 };
       const owner = Math.random() > 0.5 ? record : 5;
       void owner.value;`
        ]
      ])
    })
    const lookup = [...mutated.graph.operations.values()].find(
      (operation) => operation.family === 'property' && mutated.textOfNode(nodeOfOperation(operation.id)) === 'owner.value'
    )
    assert.ok(lookup?.family === 'property')
    assert.equal(lookup.exactAbsentMemberArms, undefined)
  }
})

test('a same-key snapshot reads a numeric native extension without making absence a stored value', () => {
  const { checker, table, mapper, flow, access, members, ledger } = inspect(
    `function update() {
       const fixed = { state: 1 }, late = { label: 'record' };
       const owner = Math.random() > 0.5 ? fixed : late;
       const before = owner.state;
       owner.state = 2;
     }
     update();`,
    'js'
  )
  const get = access('owner.state', (node) => ts.isVariableDeclaration(node.parent) && node.parent.initializer === node)
  const resolver = createMutableFieldResolver(checker, table, flow, mapper.typeOf, mapper.typeAt.bind(mapper), undefined, () => true)
  const read = ledger.capture(
    () => resolver.ordinaryNamedDataReadAt(get),
    () => true
  ).value
  assert.ok(read)
  assert.deepEqual(members(read.type), ['number', 'undefined'])
  assert.deepEqual(read.absent, [])
})

test('a same-key data copy reads a settled recursive slot from its exact owner', () => {
  const check = (changed: boolean, mismatched: boolean) => {
    const { checker, mapper, table, flow, access, ledger } = inspect(
      `const item = { next: null };
       item.next = item;
       const queue = { head: null };
       queue.head = item;
       function clone(owner) { return { head: owner.head }; }
       ${changed ? 'Object.defineProperty(queue, "head", { get() { return null; } });' : ''}
       clone(queue);`,
      'js'
    )
    const get = access('owner.head')
    const rootBinding = checker.getSymbolAtLocation(access('queue.head').expression)?.valueDeclaration
    assert.ok(rootBinding && ts.isVariableDeclaration(rootBinding) && rootBinding.initializer)
    const root = rootBinding.initializer
    assert.ok((checker.getTypeAtLocation(get).flags & ts.TypeFlags.Any) !== 0)
    const item = table.anchor('recursive-copy-slot-item').id
    const optional = table.intern({ kind: 'union', members: [item, mapper.typeOf(checker.getNullType())] })
    const field = (key: string) => ({
      key: { kind: 'string' as const, value: key },
      type: optional,
      optional: false,
      readonly: false,
      accessor: null
    })
    table.complete(item, { kind: 'object', members: [field('next')], index: [], membersDropped: false })
    const owner = table.intern({ kind: 'object', members: [field('head')], index: [], membersDropped: false })
    const otherOwner = table.intern({ kind: 'object', members: [field('head'), field('other')], index: [], membersDropped: false })
    const resolver = createMutableFieldResolver(
      checker,
      table,
      flow,
      mapper.typeOf,
      (node) => (node === get.expression ? owner : node === root ? (mismatched ? otherOwner : owner) : mapper.typeAt(node)),
      undefined,
      () => true
    )
    return {
      selected: ledger.capture(
        () => resolver.ordinaryNamedDataReadAt(get),
        () => true
      ).value,
      optional
    }
  }
  const selected = check(false, false)
  assert.deepEqual(selected.selected, { type: selected.optional, absent: [] })
  assert.equal(check(true, false).selected, null)
  assert.equal(check(false, true).selected, null)
})

test('a same-key clone keeps its native slot when assigned to an inferred local', () => {
  const check = (annotation: string, exposure: string, seed = '{ count: 1 }', update = '{ count: 2 }') => {
    const { checker, mapper, ledger, access, members, flow } = inspect(
      `function copy(holder) {
         ${annotation} let current = holder.original;
         current = { value: holder.value };
         current.value = ${update};
         ${exposure}
         return current.value;
       }
       const holder = { original: null, value: ${seed} };
       console.log(copy(holder));`,
      'js'
    )
    const declaration = access('holder.value').parent
    assert.ok(ts.isPropertyAssignment(declaration) && ts.isObjectLiteralExpression(declaration.parent))
    const literal = declaration.parent
    const field = checker.getSymbolAtLocation(declaration.name)!
    const raw = checker.getTypeOfSymbolAtLocation(field, literal)
    assert.ok((raw.flags & ts.TypeFlags.Any) !== 0)
    assert.ok((checker.getContextualType(literal)!.flags & ts.TypeFlags.Any) !== 0)
    if (!exposure) {
      const session = sourceValueSessionOf(checker, flow)
      assert.equal(
        ledger.capture(
          () => session.memberStorageValuesOf(literal, 'value'),
          () => true
        ).value?.length,
        2
      )
    }
    const storage = ledger.capture(
      () => mapper.mutableFieldStorageTypeOf(field, mapper.typeOf(raw)),
      () => true
    ).value
    return storage && members(storage)
  }
  assert.deepEqual(check('', ''), ['object'])
  assert.deepEqual(check('', '', '!1', '!0'), ['boolean'])
  assert.equal(check('/** @type {any} */', ''), null)
  assert.equal(check('', 'opaque(current);'), null)
})

test('a sealed ordinary Get projects its actual receiver while retaining a nullish throw', () => {
  const check = (foreignTag: number, multiple = false) => {
    const entry = resolve('test/fixtures/closed-native-slot-layout.js')
    const source = `// @ts-nocheck
      export {};
      function Frame(tag, state) { this.tag = tag; this.state = state; }
      const hook = { value: 1, queue: null };
      const foreign = { get value() { throw Error('foreign getter'); }, foreign: true };
      const alternate = ${multiple ? "{ value: 'second', own: true }" : '[]'};
      function visit(frame) {
        switch (frame.tag) {
          case 5: const selected = frame.state; return selected.value;
          default: return 0;
        }
      }
      console.log(visit(new Frame(5, hook)), visit(new Frame(${foreignTag}, foreign)), visit(new Frame(${multiple ? 5 : 3}, alternate)));
      try { visit(new Frame(5, null)); } catch (error) { console.log('caught'); }
      ${multiple ? "try { visit(new Frame(5, undefined)); } catch (error) { console.log('caught undefined'); }" : ''}
    `
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([[entry, source]])
    })
    const reads = (result.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap((block) => block.operations))
    const get = reads.find(
      (operation) =>
        operation.kind === 'get' &&
        operation.lineage &&
        result.graph.operations
          .get(operationOfResult(operation.lineage))
          ?.operands.some((operand) => operand.role === 'key' && operand.source.kind === 'constant' && operand.source.text === 'value')
    )
    assert.ok(get?.kind === 'get')
    return { result, get }
  }
  const selected = check(3)
  assert.ok(selected.result.source, JSON.stringify([...selected.result.refusals, ...selected.result.emissionRefusals]))
  assert.deepEqual(selected.get.result.representation, { kind: 'scalar', domain: 'number' })
  const receiver = selected.get.receiver.representation
  assert.ok(receiver.kind === 'record' && receiver.ownership === 'shared-refcount')
  assert.match(selected.result.source, /gea_native_selection[^;]+;[\s\S]*return GeaSelectionTarget\{\};/)
  assert.doesNotMatch(selected.result.source, /Value::box\(gea::Value::Tag::Number/)
  const mixed = check(3, true)
  assert.ok(mixed.result.source, JSON.stringify([...mixed.result.refusals, ...mixed.result.emissionRefusals]))
  const mixedReceiver = mixed.get.receiver.representation
  assert.ok(mixedReceiver.kind === 'tagged-union')
  assert.deepEqual(
    mixedReceiver.arms.map((arm) => arm.value.kind),
    ['undefined', 'null', 'tagged-union']
  )
  const present = mixedReceiver.arms.find((arm) => arm.tag === 'present')?.value
  assert.ok(present?.kind === 'tagged-union' && present.arms.length === 2)
  const reachable = check(5)
  assert.equal(reachable.get.result.representation.kind, 'dynamic')
})

test('ordinary named read receipts keep copied data separate from missing keys', () => {
  const check = (replacement: string) => {
    const { checker, ledger, flow, access } = inspect(
      `const record = Object.assign({}, { value: undefined });
       const array = [];
       const owner = Math.random() > 0.5 ? record : array;
       ${replacement}
       void owner.value;`,
      'js'
    )
    const session = sourceValueSessionOf(checker, flow)
    return ledger.capture(
      () => session.ordinaryNamedDataReadRootsOf(access('owner.value')),
      () => true
    ).value
  }
  const roots = check('')
  assert.ok(roots)
  assert.ok(roots.some(({ root, absent }) => ts.isObjectLiteralExpression(root) && root.properties.length === 0 && !absent))
  assert.ok(roots.some(({ root, absent }) => ts.isArrayLiteralExpression(root) && absent))
  assert.equal(check('Object.defineProperty(record, "value", {get() { return 1 }})'), null)
})

test('a recursive assignment copy reaches both the native return and call layouts', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `
        // @ts-nocheck
        export {};
        function Queue() { this.baseState = null; }
        function run(queue, patch) {
          var state = queue.baseState;
          for (let i = 0; i < 2; ++i) state = Object.assign({}, state, patch);
          return state;
        }
        const owner = new Queue();
        const record = { n: 7 };
        owner.baseState = { cache: record, step: 0 };
        const present = run(owner, { step: 1 });
        console.log(present === owner.baseState);
        owner.baseState = { cache: null, step: 0 };
        const installedNull = run(owner, { step: 2 });
        console.log(installedNull === owner.baseState);
        owner.baseState = { step: 0 };
        const absent = run(owner, { step: 3 });
        console.log(absent === owner.baseState);
      `
      ]
    ])
  })
  assert.ok(result.source, JSON.stringify(result.refusals))
  const bodies = result.irBodies ?? []
  const copy = bodies.find(({ abi }) => abi?.result.kind === 'optional')
  assert.ok(copy)
  const layout = copy.abi?.result
  assert.ok(layout?.kind === 'optional' && layout.payload.kind === 'tagged-union')
  assert.equal(layout.payload.arms.length, 4)
  assert.equal(layout.payload.arms.filter(({ value }) => value.kind === 'record' && value.fields.length === 0).length, 1)
  for (const { terminator } of copy.blocks.values()) {
    if (terminator.kind === 'return') assert.deepEqual(terminator.value?.representation, layout)
  }
  const calls = bodies.flatMap(({ blocks }) => [...blocks.values()].flatMap(({ operations }) => operations))
  const nativeCalls = calls.filter((operation) => operation.kind === 'call' && operation.result?.representation.kind === 'optional')
  assert.equal(nativeCalls.length, 3)
  for (const operation of nativeCalls) {
    assert.equal(operation.kind, 'call')
    assert.deepEqual(operation.result?.representation, layout)
  }
})

test('ordinary named reads preserve an optional copied field in its native layout', () => {
  const { checker, mapper, ledger, table, flow, access, members } = inspect(
    `/** @type {{value?: number}} */
     const data = { value: 1 };
     const record = Object.assign({}, data);
     const array = [];
     const owner = Math.random() > 0.5 ? record : array;
     void owner.value;`,
    'js'
  )
  const get = access('owner.value')
  const resolver = createMutableFieldResolver(checker, table, flow, mapper.typeOf, mapper.typeAt.bind(mapper), undefined, () => true)
  const read = ledger.capture(
    () => resolver.ordinaryNamedDataReadAt(get),
    () => true
  ).value
  assert.ok(read)
  assert.deepEqual(members(read.type), ['number', 'undefined'])
})

test('ordinary named reads type a copied extension without declaring it absent', () => {
  const { checker, mapper, ledger, table, flow, access, members } = inspect(
    `function copy(source) { return Object.assign({}, source); }
     const owner = Math.random() > 0.5 ? copy({ value: Math.random() > 0.5 ? 1 : undefined }) : [];
     void owner.value;`,
    'js'
  )
  const get = access('owner.value')
  const source = sourceValueSessionOf(checker, flow)
  const roots = ledger.capture(
    () => source.ordinaryNamedDataReadRootsOf(get),
    () => true
  ).value
  assert.ok(roots)
  assert.ok(roots.some(({ copiedValues }) => copiedValues?.some((value) => ts.isVoidExpression(value) && !value.parent)))
  const physical = table.intern({ kind: 'union', members: roots.map(({ root }) => mapper.typeAt(root)) })
  const resolver = createMutableFieldResolver(
    checker,
    table,
    flow,
    mapper.typeOf,
    (node) => (node === get.expression ? physical : mapper.typeAt(node)),
    undefined,
    () => true
  )
  const read = ledger.capture(
    () => resolver.ordinaryNamedDataReadAt(get),
    () => true
  ).value
  assert.ok(read)
  assert.deepEqual(members(read.type), ['number', 'undefined'])
  assert.deepEqual(read.absent.flatMap(members), ['array'])
})

test('raw Any initializer keeps the exact native storage of the original queue member', () => {
  const { checker, mapper, ledger, table, flow, access } = inspect(
    `function Cell() { this.state = null; this.queue = null; }
     function initialize(owner) { owner.queue = { base: owner.state }; }
     function start() {
       let owner = new Cell();
       owner.state = { selected: 1 };
       initialize(owner);
       owner.queue.base = { later: 2 };
     }
     start();`,
    'js'
  )
  const initializer = access('owner.state', (node) => ts.isPropertyAssignment(node.parent))
  const declaration = initializer.parent
  assert.ok(ts.isPropertyAssignment(declaration))
  const member = checker.getSymbolAtLocation(declaration.name)
  assert.ok(member)
  const raw = checker.getTypeOfSymbol(member)
  assert.ok((raw.flags & ts.TypeFlags.Any) !== 0)
  const resolver = createMutableFieldResolver(checker, table, flow, mapper.typeOf, mapper.typeAt.bind(mapper), undefined, () => true)
  const stored = ledger.capture(
    () => resolver.storageTypeOf(member, mapper.typeOf(raw)),
    () => true
  ).value
  assert.ok(stored)
  const shape = table.get(stored).shape
  assert.ok(shape.kind === 'union')
  const keys = shape.members.flatMap((id) => {
    const arm = table.get(id).shape
    assert.ok(arm.kind === 'object')
    return arm.members.flatMap(({ key }) => (key.kind === 'string' ? [key.value] : []))
  })
  assert.deepEqual(keys.sort(), ['later', 'selected'])
})

test('a compatible native slot uses the evaluated chained assignment value after checker erasure', () => {
  const { checker, mapper, ledger, table, flow, access, members } = inspect(
    `const original = { value: null, sibling: null };
     globalThis.publish(original);
     function write(input) {
       const target = /** @type {typeof original} */ (JSON.parse('{}'));
       target.value = target.sibling = input;
     }
     write(3);`,
    'js'
  )
  const member = checker.getPropertyOfType(checker.getTypeAtLocation(access('target.value').expression), 'value')
  assert.ok(member)
  const slot = access('target.value')
  assert.ok(ts.isBinaryExpression(slot.parent))
  assert.ok(ts.isIdentifier(slot.expression))
  const receiver = slot.expression
  const assignment = slot.parent.right
  assert.ok((checker.getTypeAtLocation(assignment).flags & ts.TypeFlags.Any) !== 0)
  assert.equal(ledger.capture(() => sourceValueSessionOf(checker, flow).literalMemberReceiverOriginsOf(receiver)).value, null)
  const resolveStorage = (closed: boolean) => {
    const resolver = createMutableFieldResolver(
      checker,
      table,
      flow,
      mapper.typeOf,
      (node) => (node === assignment ? mapper.typeOf(closed ? checker.getNumberType() : checker.getAnyType()) : mapper.typeAt(node)),
      undefined,
      () => true
    )
    const floor = mapper.typeOf(checker.getTypeOfSymbol(member))
    return ledger.capture(
      () => resolver.storageTypeOf(member, floor),
      () => true
    ).value
  }
  const storage = resolveStorage(true)
  assert.ok(storage)
  assert.deepEqual(members(storage), ['null', 'number'])
  // Even when the assignment's checker type is erased, the closed call
  // supplies the exact numeric value of its rightmost operand.
  assert.equal(resolveStorage(false), storage)
})

test('a chained Set retains every closed initializer carrier when a lazy rebinding never completes', () => {
  const project = (initializer: string) => {
    const { ledger, mapper, access, members } = inspect(
      `function mount(input) {
         const hook = { current: null, baseline: null };
         if (typeof input === 'function') {
           const initialize = input;
           input = initialize();
         }
         hook.current = hook.baseline = input;
         return hook;
       }
       mount(25);
       mount('focus');
       ${initializer}`,
      'js',
      'declare function opaque(): unknown;',
      undefined,
      (proof) => proof()
    )
    const write = access('hook.baseline').parent
    assert.ok(ts.isBinaryExpression(write))
    return ledger.capture(
      () => members(mapper.typeAt(write)),
      () => true
    ).value
  }
  assert.deepEqual(project(''), ['number', 'string'])
  assert.deepEqual(project('mount(() => opaque());'), ['any'])
})

test('a compatible native slot uses an exact rebound inferred writer', () => {
  const project = (intervening: string, writes: string) => {
    const { checker, mapper, ledger, table, flow, access, members } = inspect(
      `const original = { value: null };
       globalThis.publish(original);
       function write(input) {
         const target = /** @type {typeof original} */ (JSON.parse('{}'));
         ${writes}
         ${intervening}
       }
       write(3);`,
      'js'
    )
    const slot = access('target.value')
    assert.ok(ts.isBinaryExpression(slot.parent))
    assert.ok((checker.getTypeAtLocation(slot.parent.right).flags & ts.TypeFlags.Any) !== 0)
    const member = checker.getPropertyOfType(checker.getTypeAtLocation(slot.expression), 'value')
    assert.ok(member)
    const resolver = createMutableFieldResolver(checker, table, flow, mapper.typeOf, mapper.typeAt.bind(mapper))
    const floor = mapper.typeOf(checker.getTypeOfSymbol(member))
    const result = ledger.capture(
      () => resolver.storageTypeOf(member, floor),
      () => true
    ).value
    return result === null ? null : members(result)
  }
  assert.deepEqual(project('', 'input = { amount: input }; target.value = input;'), ['null', 'object'])
  assert.deepEqual(project('', '(input = { amount: input }, target.value = input);'), ['null', 'object'])
  assert.equal(project("if (Math.random() > 0.5) input = JSON.parse('null'); target.value = input;", 'input = { amount: input };'), null)
  assert.equal(project("(() => { input = JSON.parse('null'); })(); target.value = input;", 'input = { amount: input };'), null)
})

test('a compatible native slot uses complete normal results of an erased call', () => {
  const project = (body: string) => {
    const { checker, mapper, ledger, table, flow, access, members } = inspect(
      `const original = { value: null };
       globalThis.publish(original);
       function payload(input) { ${body} }
       const target = /** @type {typeof original} */ (JSON.parse('{}'));
       target.value = payload(3);`,
      'js'
    )
    const slot = access('target.value')
    assert.ok(ts.isBinaryExpression(slot.parent))
    assert.ok((checker.getTypeAtLocation(slot.parent.right).flags & ts.TypeFlags.Any) !== 0)
    const member = checker.getPropertyOfType(checker.getTypeAtLocation(slot.expression), 'value')
    assert.ok(member)
    const resolver = createMutableFieldResolver(checker, table, flow, mapper.typeOf, mapper.typeAt.bind(mapper))
    const floor = mapper.typeOf(checker.getTypeOfSymbol(member))
    const result = ledger.capture(
      () => resolver.storageTypeOf(member, floor),
      () => true
    ).value
    return result === null ? null : members(result)
  }
  assert.deepEqual(project('return input;'), ['null', 'number'])
  assert.equal(project("return Math.random() > 0.5 ? input : JSON.parse('{}');"), null)
})

test('a compatible native slot uses all normal reaching branch writes', () => {
  const project = (alternate: string, suffix = '', setup = '') => {
    const { checker, mapper, ledger, table, flow, access, members } = inspect(
      `const original = { value: null };
       globalThis.publish(original);
       function write(input) {
         const target = /** @type {typeof original} */ (JSON.parse('{}'));
         ${setup}
         if (Math.random() > 0.5) input = { amount: 1 };
         else { input = ${alternate}; ${suffix} }
         target.value = input;
       }
       write(3);`,
      'js'
    )
    const slot = access('target.value')
    assert.ok(ts.isBinaryExpression(slot.parent))
    assert.ok((checker.getTypeAtLocation(slot.parent.right).flags & ts.TypeFlags.Any) !== 0)
    const member = checker.getPropertyOfType(checker.getTypeAtLocation(slot.expression), 'value')
    assert.ok(member)
    const resolver = createMutableFieldResolver(checker, table, flow, mapper.typeOf, mapper.typeAt.bind(mapper))
    const floor = mapper.typeOf(checker.getTypeOfSymbol(member))
    const result = ledger.capture(
      () => resolver.storageTypeOf(member, floor),
      () => true
    ).value
    return result === null ? null : members(result)
  }
  assert.deepEqual(project("'other'"), ['null', 'object', 'string'])
  assert.equal(project("JSON.parse('{}')"), null)
  assert.deepEqual(project("'other'", "if (globalThis.stop()) throw Error('stop'); globalThis.notify();"), ['null', 'object', 'string'])
  assert.equal(project("'other'", "if (globalThis.stop()) input = JSON.parse('{}');"), null)
  assert.equal(project("'other'", 'notify();', "const notify = () => { input = JSON.parse('{}'); };"), null)
})

test('a compatible native slot retires an open writer in an unobserved callable publication', () => {
  const file = resolve('test/fixtures/binding-composition.js')
  const project = (observation: string) =>
    compile({
      rootFileNames: [file],
      projectFileName: null,
      javaScriptSources: true,
      closedScriptScope: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          file,
          `// @ts-nocheck
          const original = { value: null };
          globalThis.publish(original);
          function update(receiver) {
            const target = /** @type {typeof original} */ (receiver);
            target.value = 3;
          }
          const dispatcher = { unused: function (input) {
            const target = /** @type {typeof original} */ (JSON.parse('{}'));
            target.value = input;
            console.log('dormant-writer-marker');
          }, selected: 7 };
          console.log(dispatcher.selected);
          update(original);
          ${observation}
          console.log(original.value);
          export {};`
        ]
      ])
    })
  const dormant = project('')
  assert.ok(dormant.source, JSON.stringify(dormant.refusals))
  assert.doesNotMatch(dormant.source, /dormant-writer-marker/)
  for (const use of ["dispatcher.unused(JSON.parse('3'));", 'globalThis.publish(dispatcher);']) {
    const observed = project(use)
    assert.equal(observed.source, null)
    assert.ok(observed.refusals?.some((refusal) => refusal.key === 'conversion:scalar(number)->null'))
  }
})

test('a pointwise own Set into an erased local receiver contributes its original field layout', () => {
  const file = resolve('test/fixtures/binding-composition.js')
  const project = (before: string) =>
    compile({
      rootFileNames: [file],
      projectFileName: null,
      javaScriptSources: true,
      closedScriptScope: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          file,
          `// @ts-nocheck
          function attach(input) {
            let holder = input;
            if (holder !== null) return holder;
            holder = { data: 1, next: null };
            const entry = { data: 2, next: null };
            ${before}
            holder.next = entry;
            globalThis.publish(holder);
            return holder;
          }
          const chain = attach(null);
          console.log(chain.next.data);
          export {};`
        ]
      ])
    })
  const exact = project('')
  assert.ok(exact.source, JSON.stringify(exact.refusals))
  const operations = [...exact.graph.operations.values()]
  assert.ok(operations.some((operation) => operation.family === 'property' && operation.nativeOwnSlot?.sealedOrdinaryWrite))
  const open = project('globalThis.publish(holder);')
  assert.equal(open.source, null)
  assert.ok(open.diagnostics.diagnostics.some((d) => d.message.includes('inferred record link lacks an intact own slot at the write')))
})

test('a loop-linked record and its postloop tail keep incompatible inferred data carriers', () => {
  const file = resolve('test/fixtures/binding-composition.js')
  const project = (tail: string) =>
    compile({
      rootFileNames: [file],
      projectFileName: null,
      javaScriptSources: true,
      closedScriptScope: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          file,
          `// @ts-nocheck
    function build(count, captured) {
      let head = null, cursor = null;
      do {
        const clone = { data: count, next: null };
        null === cursor ? (head = cursor = clone) : (cursor = cursor.next = clone);
        count--;
      } while (count > 0);
      null === cursor ? (head = cursor = captured) : (cursor = cursor.next = captured);
      return head;
    }
    const chain = build(2, ${tail});
    console.log(chain.next.data);
    export {};`
        ]
      ])
    })
  const result = project("{ data: 'tail', next: null }")
  assert.ok(result.source, JSON.stringify(result.refusals))
  const operations = [...result.graph.operations.values()]
  const allocation = (literal: string) =>
    operations.find((operation) => operation.family === 'allocation' && result.textOfNode(nodeOfOperation(operation.id)) === literal)
  const clone = allocation('{ data: count, next: null }')
  const tail = allocation("{ data: 'tail', next: null }")
  assert.ok(clone && tail)
  assert.notEqual(clone.results[0]!.type, tail.results[0]!.type)
  assert.equal(
    operations.filter(
      (operation) =>
        operation.family === 'property' &&
        operation.internalMethod === 'set' &&
        operation.nativeOwnSlot?.key === 'next' &&
        operation.nativeOwnSlot.sealedOrdinaryWrite
    ).length,
    2
  )
  const opaque = project('globalThis.makeCaptured()')
  assert.equal(opaque.source, null)
  assert.ok(opaque.diagnostics.diagnostics.some((d) => d.message.includes('inferred null field has an unrepresentable writer')))
})

test('a recovered native receiver reads its actual non-array field storage despite checker erasure', () => {
  const { checker, mapper, ledger, table, flow, access, members } = inspect(
    `function Cell() { this.state = null }
     function get(owner) { return owner.state; }
     const cell = new Cell();
     cell.state = { value: 1 };
     get(cell);`,
    'js'
  )
  const get = access('owner.state')
  const raw = checker.getTypeAtLocation(get.expression)
  assert.ok((raw.flags & ts.TypeFlags.Any) !== 0)
  const session = sourceValueSessionOf(checker, flow)
  const root = ledger.capture(() => session.valuesOf(get.expression)).value?.[0]
  assert.ok(root && ts.isNewExpression(root))
  const nativeOwner = mapper.typeOf(checker.getTypeAtLocation(root))
  const read = (owner: ReturnType<typeof mapper.typeAt>, inferred: boolean) => {
    const resolver = createMutableFieldResolver(
      checker,
      table,
      flow,
      mapper.typeOf,
      (node) => (node === get.expression ? owner : mapper.typeAt(node)),
      undefined,
      () => inferred
    )
    const result = ledger.capture(() => resolver.readTypeAt(get)).value
    return result && members(result)
  }
  assert.deepEqual(read(nativeOwner, true), ['null', 'object'])
  assert.notDeepEqual(read(mapper.typeOf(raw), true), ['null', 'object'])
  assert.notDeepEqual(read(nativeOwner, false), ['null', 'object'])
})

test('a same-field clone initializer retains later native queue writes', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    function createQueue() { return { callbacks: null, stamp: 1 }; }
    function cloneQueue(queue) { return { callbacks: queue.callbacks, cloned: true }; }
    function createUpdate() { return { callback: null }; }
    function append(queue, update) {
      const callback = update.callback;
      let current;
      null !== callback && (
        (current = queue.callbacks),
        null === current ? (queue.callbacks = [callback]) : current.push(callback)
      );
    }
    const first = createQueue();
    const queue = Math.random() > 0.5 ? first : cloneQueue(first);
    const update = createUpdate();
    if (Math.random() > 0.5) update.callback = () => { console.log('ran'); };
    append(queue, update);
    console.log(queue.callbacks?.length);
  `
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.notEqual(result.source, null, JSON.stringify(result.emissionRefusals))
})

test('a bound dispatcher captures the actual queue rather than its null initializer', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    function makeHook() { return { memoizedState: null, baseState: null, queue: null }; }
    function mountImpl(initial) {
      const hook = makeHook();
      if ('function' === typeof initial) initial = initial();
      hook.memoizedState = hook.baseState = initial;
      hook.queue = { pending: null, lanes: 0, dispatch: null, lastRenderedState: initial };
      return hook;
    }
    function apply(owner, queue, action) { owner.applied++; queue.lanes = 7; }
    const owner = { applied: 0 };
    function handleAuxiliary(n) { owner.applied += n; }
    const auxiliaryDispatch = handleAuxiliary.bind(null);
    function mountAuxiliary(initial) {
      const hook = makeHook();
      hook.memoizedState = initial;
      hook.queue = { pending: null, lanes: 1, dispatch: null, lastRenderedState: initial, auxiliary: true };
      hook.queue.dispatch = auxiliaryDispatch;
      return hook;
    }
    const aux = mountAuxiliary(4);
    console.log(aux.queue.auxiliary);
    const dispatcher = { use: function(initial) {
      initial = mountImpl(initial);
      var queue = initial.queue, bound = apply.bind(null, owner, queue);
      queue.dispatch = bound;
      console.log(queue.dispatch === bound);
      bound(1);
      console.log(queue.lanes);
      return bound;
    }};
    const set = dispatcher.use(0);
    set(7);
    console.log(aux.queue.dispatch === auxiliaryDispatch, owner.applied);
  `
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    includeIr: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(result.source, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  const queue = result.irBodies?.find((body) => body.functionName === 'apply')?.abi?.parameters[1]?.value
  assert.ok(queue?.kind === 'record' || queue?.kind === 'native-record-ref', JSON.stringify(queue))

  const actualNull = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `
      export {};
      let effects = 0;
      function consume(value) { return value === null; }
      function make() {
        const box = { get queue() { effects++; return null; } };
        const candidate = box.queue;
        return consume.bind(null, candidate);
      }
      const bound = make();
      console.log(bound(), effects);
    `
      ]
    ])
  })
  assert.ok(actualNull.source, JSON.stringify(actualNull.refusals))
  assert.equal(actualNull.irBodies?.find((body) => body.functionName === 'consume')?.abi?.parameters[0]?.value.kind, 'null')
})

test('an indexed bound call preserves the native callable in an inferred member result array', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    function transition(owner, queue, pending, finished, callback) {
      if (queue !== null) queue.count++;
      callback();
    }
    const owner = { calls: 0 };
    function makeHook() { return { queue: null }; }
    function mount(initial) {
      const state = makeHook();
      state.queue = { count: 0, state: initial };
      return state;
    }
    function startHostTransition() {
      const queue = { count: 0, state: { done: false } };
      transition(owner, queue, { done: true }, { done: false }, () => { owner.calls++; });
    }
    const dispatcher = { transition: function() {
      var state = mount(false);
      state = transition.bind(null, owner, state.queue, true, false);
      return [false, state];
    }};
    const pair = dispatcher.transition();
    pair[1](() => { owner.calls++; });
    startHostTransition();
    console.log(owner.calls);
  `
  const build = (input: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([[entry, input]])
    })
  const result = build(source)
  assert.ok(result.source, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  const array = result.irBodies?.find((body) => body.abi?.result?.kind === 'array-object')?.abi?.result
  assert.equal(array?.kind, 'array-object')
  const element = array.element.kind === 'optional' ? array.element.payload : array.element
  assert.equal(element.kind, 'tagged-union')
  assert.deepEqual(
    element.arms.map((arm) => arm.value.kind),
    ['scalar', 'function-value-dispatch']
  )

  const stated = build(
    source.replace('transition: function() {', 'transition: /** @returns {(boolean | { queue: null })[]} */ function() {')
  )
  assert.ok(stated.refusals.some((refusal) => refusal.stage === 'certify' && refusal.key.startsWith('conversion:function-value-dispatch')))

  const mixed = build(
    source.replace(
      'pair[1](() => { owner.calls++; });',
      'if (Math.random() < 0.5) pair[1] = function() { this[1] = 2; }; pair[1](() => { owner.calls++; });'
    )
  )
  assert.ok(mixed.refusals.some((refusal) => refusal.stage === 'certify' && refusal.key.startsWith('conversion:function-value-dispatch')))
})

test('a late guarded named writer sizes its original literal slot', () => {
  const { checker, mapper, ledger, flow, access, members } = inspect(
    `function Frame(tag) { this.tag = tag; this.queue = null; }
     function make(tag) { return new Frame(tag); }
     function patch(frame) { const queue = frame.queue; queue.callbacks = [() => 3]; }
     function route(frame) { switch (frame.tag) { case 1: patch(frame); } }
     const decoy = { seed: true };
     const active = { callbacks: null }, inactive = { callbacks: null };
     const first = make(1), other = make(2);
     first.queue = active; other.queue = inactive;
     route(first); route(other);
     void decoy.seed; void active.callbacks;`,
    'js'
  )
  const decoy = checker.getSymbolAtLocation(access('decoy.seed').expression)?.valueDeclaration
  assert.ok(decoy && ts.isVariableDeclaration(decoy) && decoy.initializer && ts.isObjectLiteralExpression(decoy.initializer))
  const seed = decoy.initializer
  ledger.capture(() => sourceValueSessionOf(checker, flow).literalMemberWritesOf(seed, 'seed'))
  const storage = (accessText: string) => {
    const node = access(accessText)
    const slot = checker.getPropertyOfType(checker.getTypeAtLocation(node.expression), 'callbacks')!
    const stated = mapper.typeOf(checker.getTypeOfSymbol(slot))
    const observed = ledger.capture(
      () => mapper.mutableFieldStorageTypeOf(slot, stated),
      () => true
    ).value
    return observed === null ? null : members(observed)
  }
  assert.deepEqual(storage('active.callbacks'), ['array', 'null'])
})

test('an entry field read uses its actual preceding caller store without narrowing the owner storage', () => {
  const { checker, mapper, ledger, access, members } = inspect(
    `function Cell() { this.saved = null; this.queue = null; }
     function initialize(owner) { owner.queue = { base: owner.saved }; }
     function start() {
       const cell = new Cell();
       cell.saved = { cache: 7 };
       initialize(cell);
       cell.saved = [8];
     }
     start();`,
    'js'
  )
  const read = ledger.capture(
    () => mapper.mutableFieldReadTypeAt(access('owner.saved')),
    () => true
  ).value
  assert.ok(read)
  assert.deepEqual(members(read), ['object'])
  const owner = checker.getTypeAtLocation(access('cell.saved').expression)
  const field = checker.getPropertyOfType(owner, 'saved')!
  const storage = ledger.capture(
    () => mapper.mutableFieldStorageTypeOf(field, mapper.typeOf(checker.getTypeOfSymbol(field))),
    () => true
  ).value
  assert.ok(storage)
  assert.deepEqual(members(storage), ['array', 'null', 'object'])
})

test('a nested own slot can use its initialized storage through an inferred constructor assignment context', () => {
  const check = (annotation: string) => {
    const { checker, mapper, ledger, access, members } = inspect(
      `class Cache { count = 0 }
       function Cell() { this.state = null }
       ${annotation}
       function publish(owner, initial) { owner.state = { value: initial }; }
       const cell = new Cell();
       publish(cell, new Cache()); void cell.state.value;`,
      'js'
    )
    const store = access('owner.state').parent
    assert.ok(ts.isBinaryExpression(store) && ts.isObjectLiteralExpression(store.right))
    const contextual = checker.getContextualType(store.right)
    assert.ok(contextual && (contextual.flags & ts.TypeFlags.Any) !== 0)
    const slot = checker.getPropertyOfType(checker.getTypeAtLocation(store.right), 'value')!
    const checkerType = checker.getTypeOfSymbol(slot)
    const storage = ledger.capture(() => mapper.mutableFieldStorageTypeOf(slot, mapper.typeOf(checkerType))).value
    return storage && members(storage)
  }
  assert.deepEqual(check(''), ['class-instance'])
  assert.equal(check('/** @param {any} owner */'), null)
})

test('a nested payload initializer uses the complete inferred own slot of a returned record', () => {
  const check = (annotation: string) => {
    const { checker, mapper, ledger, access, members } = inspect(
      `class Item { value = 1 }
       function createUpdate() { return {
         ${annotation}
         payload: null
       } }
       function publish(initial) {
         const update = createUpdate();
         update.payload = { element: initial };
         return update;
       }
       const update = publish(new Item()); void update.payload.element;`,
      'js'
    )
    const store = access('update.payload', (node) => ts.isBinaryExpression(node.parent) && node.parent.left === node).parent
    assert.ok(ts.isBinaryExpression(store) && ts.isObjectLiteralExpression(store.right))
    const contextual = checker.getContextualType(store.right)
    assert.ok(contextual && (contextual.flags & (annotation ? ts.TypeFlags.Any : ts.TypeFlags.Null)) !== 0)
    const slot = checker.getPropertyOfType(checker.getTypeAtLocation(store.right), 'element')!
    const stated = mapper.typeOf(checker.getTypeOfSymbol(slot))
    const storage = ledger.capture(() => mapper.mutableFieldStorageTypeOf(slot, stated)).value
    return storage && members(storage)
  }
  assert.deepEqual(check(''), ['class-instance'])
  assert.equal(check('/** @type {any} */'), null)
})

test('a nested payload stores exact incoming values through an inferred null context', () => {
  const check = (annotation: string, extra: string) => {
    const { checker, mapper, ledger, access, members } = inspect(
      `class Item { value = 1 }
       function createUpdate(lane) { return {
         lane: lane, tag: 0,
         ${annotation}
         payload: null, next: null
       }; }
       function publish(initial, replace) {
         let update = createUpdate(1);
         ${extra}
         update.payload = { element: initial };
         return update;
       }
       const update = publish(new Item(), Math.random() > 0.5);
       void update.payload.element;
       publish(null, false);`,
      'js'
    )
    const store = access('update.payload', (node) => ts.isBinaryExpression(node.parent) && node.parent.left === node).parent
    assert.ok(ts.isBinaryExpression(store) && ts.isObjectLiteralExpression(store.right))
    const contextual = checker.getContextualType(store.right)
    if (!extra) assert.ok(contextual && (contextual.flags & ts.TypeFlags.Null) !== 0)
    const slot = checker.getPropertyOfType(checker.getTypeAtLocation(store.right), 'element')!
    const stated = mapper.typeOf(checker.getTypeOfSymbol(slot))
    const storage = ledger.capture(() => mapper.mutableFieldStorageTypeOf(slot, stated)).value
    return storage && members(storage)
  }
  assert.deepEqual(check('', ''), ['class-instance', 'null'])
  assert.equal(check('/** @type {null} */', ''), null)
  assert.equal(check('', 'if (replace) update = { lane: 0, tag: 0, payload: 0, next: null };'), null)
})

test('a nested literal can borrow a differently named slot from the same exact owner', () => {
  const check = (annotation: string, sameOwner: boolean) => {
    const root = sameOwner ? 'owner' : 'peer'
    const { checker, mapper, ledger, access, members } = inspect(
      `class Cache { count = 0 }
       function Cell() { this.saved = null; this.queue = null; }
       ${annotation}
       function publish(owner, peer) { owner.queue = { base: ${root}.saved }; }
       const cell = new Cell(), peer = new Cell();
       cell.saved = new Cache();
       peer.saved = new Cache();
       publish(cell, peer);
       cell.queue.base = new Cache();
       void cell.queue.base;`,
      'js'
    )
    const store = access('owner.queue').parent
    assert.ok(ts.isBinaryExpression(store) && ts.isObjectLiteralExpression(store.right))
    const contextual = checker.getContextualType(store.right)
    assert.ok(contextual && (contextual.flags & ts.TypeFlags.Any) !== 0)
    const slot = checker.getPropertyOfType(checker.getTypeAtLocation(store.right), 'base')!
    const checkerType = checker.getTypeOfSymbol(slot)
    assert.ok((checkerType.flags & ts.TypeFlags.Any) !== 0)
    const storage = ledger.capture(() => mapper.mutableFieldStorageTypeOf(slot, mapper.typeOf(checkerType))).value
    return storage && members(storage)
  }
  assert.deepEqual(check('', true), ['class-instance', 'null'])
  assert.equal(check('', false), null)
  assert.equal(check('/** @param {any} owner */', true), null)
})

test('a complete own slot replaces an inferred open initializer without erasing authored dynamic storage', () => {
  const check = (annotation: string, extra: string) => {
    const { checker, mapper, ledger, access, members } = inspect(
      `
      class State { value = 1 }
      ${annotation}
      function create(initial) { return { current: initial } }
      const owner = create(null);
      owner.current = new State();
      owner.current = 1;
      ${extra}
      void owner.current;
      `,
      'js'
    )
    const slot = checker.getSymbolAtLocation(access('owner.current').name)!
    const checkerType = checker.getTypeOfSymbol(slot)
    assert.ok((checkerType.flags & ts.TypeFlags.Any) !== 0)
    const storage = ledger.capture(() => mapper.mutableFieldStorageTypeOf(slot, mapper.typeOf(checkerType))).value
    return storage && members(storage)
  }
  assert.deepEqual(check('', ''), ['class-instance', 'null', 'number'])
  assert.equal(check('/** @param {any} initial */', ''), null)
  assert.equal(check('/** @returns {{ current: any }} */', ''), null)
  assert.equal(check('', 'owner.current = globalThis.opaque;'), null)
  assert.equal(check('', 'globalThis.opaqueConsumer(owner);'), null)
})

test('a sealed slot receiver uses the same physical layout for construction, calls and body reads', () => {
  const entry = resolve('test/fixtures/closed-native-slot-layout.js')
  const source = `// @ts-nocheck
    export {};
    function install(initial) { return { current: initial }; }
    function save(receiver, value) { console.log(receiver.current); receiver.current = value; }
    function retag(cell) {
      switch (cell.tag) { case 16: cell.tag = 10; break; }
    }
    function dispatch(cell) {
      switch (cell.tag) {
        case 10: save(cell.other, 2); break;
        case 0: save(context, 1); break;
      }
    }
    const context = install(null), other = 'non-context', cell = { tag: 0, other };
    retag(cell); dispatch(cell); save(context, { count: 1 }); console.log(context.current);
  `
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
})

test('a proved native string get sizes a slot despite the open checker view', () => {
  const check = (call: string, acceptNativeRead = true) => {
    const { checker, table, mapper, flow, ledger, access, members, ambientFile } = inspect(
      `const holder = { current: 0 };
      function write(receiver) { holder.current = receiver.tagName }
      const node = nativeRoot.make();
      ${call}
      void holder.current;`,
      'js',
      `interface NativeNode { readonly tagName: string }
      interface NativeRoot {
        /** @gea-host-fresh-ordinary-result */
        make(): NativeNode
      }
      declare const nativeRoot: NativeRoot;`
    )
    attachSourceNativeGlobals(
      flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: ambientFile,
            initiallyClosedPropertySurface: true,
            sourceOwnsPropertySidecar: true,
            resultsInitiallyClosedPropertySurface: ['make'],
            resultProperties: { make: { tagName: 'string' } }
          }
        ]
      ])
    )
    const get = access('receiver.tagName')
    assert.ok((checker.getTypeAtLocation(get).flags & ts.TypeFlags.Any) !== 0)
    const slot = checker.getSymbolAtLocation(access('holder.current').name)!
    const floor = mapper.typeOf(checker.getTypeOfSymbol(slot))
    const resolver = createMutableFieldResolver(
      checker,
      table,
      flow,
      (type) => mapper.typeOf(type),
      (node) => mapper.typeOf(checker.getTypeAtLocation(node)),
      (work) => {
        const proof = ledger.capture(work)
        return acceptNativeRead || proof.requirements.every((requirement) => requirement.hostResultMember !== 'tagName')
          ? proof.value
          : null
      }
    )
    const held = ledger.capture(() => resolver.storageTypeOf(slot, floor)).value
    return held === null ? null : members(held)
  }
  assert.deepEqual(check('write(node);'), ['number', 'string'])
  assert.equal(check('write(node);', false), null)
  assert.equal(check('write(node); write(unknown());'), null)
})

test('sealed slot storage keeps native factories and nullable host reads despite checker erasure', () => {
  const check = (other: string, accepts: boolean) => {
    const { checker, table, mapper, flow, ledger, access, members, ambientFile } = inspect(
      `const holder = { current: 0 };
       function save(owner) {
         const node = owner.create();
         holder.current = node;
         holder.current = node.next;
       }
       save(nativeOwner);
       ${other}
       void holder.current;`,
      'js',
      `interface NativeNode {
         readonly mark: number;
         /** @gea-host-read-ordinary-or-null */
         readonly next: NativeNode | null;
       }
       interface NativeOwner {
         /** @gea-host-fresh-ordinary-result */
         create(): NativeNode;
       }
       declare const nativeOwner: NativeOwner;`
    )
    attachSourceNativeGlobals(
      flow,
      new Map([
        [
          'nativeOwner',
          {
            declarationName: 'nativeOwner',
            declarationFileName: ambientFile,
            initiallyClosedPropertySurface: true,
            sourceOwnsPropertySidecar: true,
            resultsInitiallyClosedPropertySurface: ['create'],
            resultProperties: { create: { next: 'sidecar-owner-or-null' } }
          }
        ]
      ])
    )
    const get = access('node.next')
    assert.ok((checker.getTypeAtLocation(get).flags & ts.TypeFlags.Any) !== 0)
    const slot = checker.getSymbolAtLocation(access('holder.current').name)!
    const resolver = createMutableFieldResolver(checker, table, flow, mapper.typeOf, (node) =>
      mapper.typeOf(checker.getTypeAtLocation(node))
    )
    const held = ledger.capture(
      () => resolver.storageTypeOf(slot, mapper.typeOf(checker.getTypeOfSymbol(slot))),
      (requirement) => accepts || requirement.intrinsic !== 'HostGlobal'
    ).value
    return held === null ? null : members(held)
  }
  assert.deepEqual(check('', true), ['declared', 'null', 'number'])
  assert.equal(check('', false), null)
  assert.equal(check("save({ create() { return { next: 'foreign' } } });", true), null)
  assert.equal(check("nativeOwner.create = () => ({ next: 'replacement' }); save(nativeOwner);", true), null)
})

test('a returned own slot preserves its formal native host and ordinary payload alternatives', () => {
  const check = (extra: string, accepts = true) => {
    const data = inspect(
      `function save(payload) { return { current: payload }; }
       function forward(owner) { return save(owner.create()); }
       forward(nativeOwner);
       save({ local: 1 });
       save(null);
       ${extra}`,
      'js',
      `interface NativeNode { readonly mark: number }
       interface NativeOwner {
         /** @gea-host-fresh-ordinary-result */
         create(): NativeNode
       }
       declare const nativeOwner: NativeOwner;`
    )
    const { checker, mapper, flow, ledger, access, members, ambientFile } = data
    attachSourceNativeGlobals(
      flow,
      new Map([
        [
          'nativeOwner',
          {
            declarationName: 'nativeOwner',
            declarationFileName: ambientFile,
            initiallyClosedPropertySurface: true,
            sourceOwnsPropertySidecar: true,
            resultsInitiallyClosedPropertySurface: ['create']
          }
        ]
      ])
    )
    const save = access('owner.create')
      .getSourceFile()
      .statements.find(
        (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name?.text === 'save'
      )
    assert.ok(save)
    const source = sourceValueSessionOf(checker, flow)
    const held = ledger.capture(
      () => source.sealedOwnDataPayloadParameterTypeOf(save.parameters[0]!),
      (requirement) => accepts || requirement.intrinsic !== 'HostGlobal'
    ).value
    return held === null ? null : members(mapper.typeOf(held))
  }
  assert.deepEqual(check(''), ['declared', 'null', 'object'])
  assert.equal(check('save(opaque());'), null)
  assert.equal(check('', false), null)
})

test('a returned native payload local preserves native storage and selects the actual call arm', () => {
  const { checker, mapper, flow, ledger, access, ambientFile, members } = inspect(
    `function save(payload) { return { current: payload }; }
     function forward(owner, ordinary) {
       var saved = owner.create();
       const result = save(saved);
       saved = ordinary;
       return result;
     }
     forward(nativeOwner, { local: 1 });`,
    'js',
    `interface NativeNode { readonly mark: number }
     interface NativeOwner {
       /** @gea-host-fresh-ordinary-result */
       create(): NativeNode;
     }
     declare const nativeOwner: NativeOwner;`
  )
  attachSourceNativeGlobals(
    flow,
    new Map([
      [
        'nativeOwner',
        {
          declarationName: 'nativeOwner',
          declarationFileName: ambientFile,
          initiallyClosedPropertySurface: true,
          sourceOwnsPropertySidecar: true,
          resultsInitiallyClosedPropertySurface: ['create']
        }
      ]
    ])
  )
  const file = access('owner.create').getSourceFile()
  const owner = file.statements.find(
    (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name?.text === 'forward'
  )
  const first = owner?.body?.statements[0]
  const second = owner?.body?.statements[1]
  assert.ok(first && second && ts.isVariableStatement(first) && ts.isVariableStatement(second))
  const local = first.declarationList.declarations[0]!
  const call = second.declarationList.declarations[0]?.initializer
  assert.ok(call && ts.isCallExpression(call))
  const actual = call.arguments[0]!
  assert.ok(ts.isIdentifier(actual))
  const source = sourceValueSessionOf(checker, flow)
  const selected = (read?: ts.Identifier, accepts = true) => {
    const type = ledger.capture(
      () => source.returnedNativePayloadLocalTypeOf(local, read),
      (requirement) => accepts || requirement.intrinsic !== 'HostGlobal'
    ).value
    return type ? members(mapper.typeOf(type)) : null
  }
  assert.deepEqual(selected(), ['declared', 'object', 'undefined'])
  assert.deepEqual(selected(actual), ['declared'])
  assert.equal(selected(actual, false), null)
})

test('nested storage follows a rebound private writer through both owner keys', () => {
  const check = (key: string) => {
    const { checker, mapper, ledger, access, members } = inspect(
      `function init(owner) { owner.box = { inner: { slot: null, stamp: 0 } } }
       function alloc() { return { id: 1 } }
       function put(target, item) {
         var cursor = target.${key}
         if (!cursor) return
         cursor = cursor.inner
         if (enabled()) {
           cursor.slot = item
           item = null
         }
       }
       function other() { return { slot: null } }
       init(external()); put(external(), alloc()); other();`,
      'js'
    )
    const store = access('owner.box').parent
    assert.ok(ts.isBinaryExpression(store) && ts.isObjectLiteralExpression(store.right))
    const inner = store.right.properties[0]!
    assert.ok(ts.isPropertyAssignment(inner))
    const slot = checker.getPropertyOfType(checker.getTypeAtLocation(inner.initializer), 'slot')!
    const stated = mapper.typeOf(checker.getTypeOfSymbol(slot))
    const storage = ledger.capture(() => mapper.mutableFieldStorageTypeOf(slot, stated)).value
    return members(storage ?? stated)
  }
  assert.deepEqual(check('box'), ['null', 'object'])
  assert.deepEqual(check('unrelated'), ['null'])
})
