import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { censusCollectionBindings, emptyCollectionBindingCensus } from './collection-bindings.js'
import { emptyParameterBindingCensus } from './parameter-bindings.js'
import { indexValueFlow } from './flow/value-flow.js'
import { wholeProgram } from './reachability.js'
import { inferredArrayElementAt } from './structural-array-element.js'
import { createIdentityTable } from './identities.js'
import { createStructuralTypeTable } from '../model/structural-type-table.js'
import { createStructuralMapper } from './structural.js'
import { compile } from '../../compiler.js'
import { nodeOfOperation, operationOfResult } from '../../identity/ids.js'
import { representationKey } from '../../representation/model.js'

test('strided array writers retain the original independent entry carriers', () => {
  const inspect = (extra: string) => {
    const entry = resolve('test/fixtures/binding-composition.js')
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `
        export {};
        function run() {
          const slots = [];
          let next = 0;
          function append(record, lane) { slots[next++] = record; slots[next++] = lane; }
          function drain() {
            for (var end = next, i = next = 0; i < end;) {
              var payload = slots[i]; slots[i++] = null;
              var priority = slots[i]; slots[i++] = null;
              console.log(payload, priority);
            }
          }
          function make(lane) { return { state: lane, next: null }; }
          /** @returns {any} */ function relayRecord() { return make(3); }
          /** @returns {any} */ function relayLane() { return 7; }
          const left = { current: null }, right = { current: null };
          left.current = relayRecord();
          right.current = relayLane();
          append(left.current, right.current);
          ${extra}
          drain();
        }
        run();
      `
        ]
      ])
    })
    const operationText = (op: Parameters<typeof nodeOfOperation>[0]) => result.textOfNode(nodeOfOperation(op))
    const allocations = [...result.graph.operations.values()].filter((op) => op.family === 'allocation')
    const append = allocations.find((op) => operationText(op.id)?.startsWith('function append('))
    const record = allocations.find((op) => operationText(op.id) === '{ state: lane, next: null }')
    assert.ok(append && record)
    const signature = result.graph.structuralTypes.get(append.results[0]!.type)?.shape
    assert.ok(signature?.kind === 'signature')
    const parameters = signature.call[0]!.parameters
    const armIds = (slot: (typeof parameters)[number]['slot']) => {
      const shape = result.graph.structuralTypes.get(slot)?.shape
      return shape?.kind === 'union' ? shape.members : [slot]
    }
    return {
      recordIsNative: armIds(parameters[0]!.slot).includes(record.results[0]!.type),
      numberIsSeparate:
        armIds(parameters[1]!.slot).every((arm) => {
          const shape = result.graph.structuralTypes.get(arm)?.shape
          return shape?.kind === 'primitive' && (shape.primitive === 'number' || shape.primitive === 'null')
        }) && armIds(parameters[1]!.slot).length === 2
    }
  }
  assert.deepEqual(inspect(''), { recordIsNative: true, numberIsSeparate: true })
  assert.equal(inspect("append(JSON.parse('{}'), right.current);").recordIsNative, false)
})

test('guarded constructor payload arrays retain distinct record and string layouts', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const fixture = (extra: string) => `
        export {};
        function Cell(tag, payload) {
          this.tag = tag;
          this.payload = payload;
        }
        function make(tag, payload) { return new Cell(tag, payload); }
        const values = [];
        function append(cell) {
          if (cell.tag === 3) {
            const selected = cell.payload;
            values.push(selected);
          }
        }
        append(make(3, { count: 1 }));
        append(make(3, "label"));
        values.push(new Date(0));
        ${extra}
        console.log(values.length);
      `
  const inspect = (extra: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([[entry, fixture(extra)]])
    })
  const closed = inspect('')
  const operations = [...closed.graph.operations.values()]
  const allocation = operations.find((op) => op.family === 'allocation' && closed.textOfNode(nodeOfOperation(op.id)) === '[]')
  assert.ok(allocation)
  const shape = closed.graph.structuralTypes.get(allocation.results[0]!.type)?.shape
  assert.ok(shape?.kind === 'array')
  const elements = closed.graph.structuralTypes.get(shape.element)?.shape
  assert.ok(elements?.kind === 'union')
  const layouts = elements.members.map((arm) => closed.graph.structuralTypes.get(arm)?.shape)
  assert.ok(layouts.some((layout) => layout?.kind === 'primitive' && layout.primitive === 'string'))
  assert.ok(
    layouts.some((layout) => layout?.kind === 'object' && layout.members.some(({ key }) => key.kind === 'string' && key.value === 'count'))
  )
  assert.ok(
    operations.some(
      (op) => closed.textOfNode(nodeOfOperation(op.id)) === 'new Date(0)' && op.results.some(({ type }) => elements.members.includes(type))
    )
  )
  assert.equal(layouts.length, 3)
  assert.ok(closed.source, JSON.stringify(closed.refusals))
  const open = inspect(`
    /** @type {any} */ const value = JSON.parse('{}');
    append(make(3, value));
  `)
  assert.equal(open.source, null)
  assert.ok(
    open.refusals.some((refusal) => refusal.key === 'census:collection:array-element-unresolved'),
    JSON.stringify(open.refusals)
  )
})

test('a saved and cleared array cell returns the original initialized storage', () => {
  const layouts = (publication: string) => {
    const entry = resolve('test/fixtures/binding-composition.js')
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `
          export {};
          const entries = [];
          entries.push(1, 'tag');
          ${publication}
          var active = null;
          function start() { var previous = active; active = null; return previous; }
          function append(v) { if (active === null) active = entries; active.push(v); }
          function render(mode) {
            switch (mode) {
              case 3:
                start();
                append(mode);
                if (active !== null) for (var i = 0; i < active.length; i += 3) {
                  var oldName = active[i+1];
                  console.log(oldName);
                }
                active = null;
                break;
              case 30:
                oldName = start();
                append(mode);
                if (oldName !== null) { oldName.push.apply(oldName, active); active = oldName; }
                break;
            }
          }
          render(3); render(30)
          `
        ]
      ])
    })
    const operations = [...result.graph.operations.values()]
    const textOf = (op: (typeof operations)[number]) => result.textOfNode(nodeOfOperation(op.id))
    const array = operations.find((op) => op.family === 'allocation' && textOf(op) === '[]')?.results[0]?.type
    assert.ok(array)
    const typeOf = (id: typeof array) => result.graph.structuralTypes.get(id)?.shape
    const throughSameArray = (id: typeof array): boolean => {
      const shape = typeOf(id)
      if (shape?.kind !== 'union' || shape.members.length !== 2 || !shape.members.includes(array)) return false
      const absent = typeOf(shape.members.find((member) => member !== array)!)
      return absent?.kind === 'primitive' && absent.primitive === 'null'
    }
    const calls = operations.filter((op) => op.family === 'invocation' && textOf(op) === 'start()')
    const snapshots = operations.filter((op) => op.family === 'reference' && textOf(op) === 'previous')
    const shape = typeOf(array)
    const element = shape?.kind === 'array' ? typeOf(shape.element) : undefined
    return {
      calls: calls.map((op) => throughSameArray(op.results[0]!.type)),
      snapshots: snapshots.map((op) => throughSameArray(op.results[0]!.type)),
      stockApply: operations.some(
        (op) => op.family === 'invocation' && textOf(op)?.startsWith('oldName.push.apply(') && op.stockArrayPushApply
      ),
      element:
        element?.kind === 'union'
          ? element.members
              .map(typeOf)
              .flatMap((arm) => (arm?.kind === 'primitive' ? [arm.primitive] : []))
              .sort()
          : []
    }
  }
  assert.deepEqual(layouts(''), { calls: [true, true], snapshots: [true], stockApply: true, element: ['number', 'string'] })
  const published = layouts('export { entries };')
  assert.ok(published.calls.every((same) => !same))
  assert.equal(published.stockApply, false)
})

test('stock push.apply uses the array carrier of a reused local and accepts a null donor', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const run = (effect = '', source = 'save()') =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          let active = null;
          function save() {
            const prior = active;
            active = null;
            return prior;
          }
          function append(n, name) {
            if (active === null) active = [];
            active.push(n, name);
          }
          function visit(appendChildren) {
            let oldName = 'first';
            console.log(oldName);
            oldName = ${source};
            if (appendChildren) append(2, 'child');
            if (oldName !== null) {
              oldName.push.apply(oldName, active);
              active = oldName;
            }
            return active;
          }
          append(1, 'root');
          ${effect}
          console.log(visit(true)?.length, visit(false)?.length);`
        ]
      ])
    })
  const stockApply = (result: ReturnType<typeof run>) =>
    [...result.graph.operations.values()].some(
      (operation) =>
        operation.family === 'invocation' &&
        result.textOfNode(nodeOfOperation(operation.id)) === 'oldName.push.apply(oldName, active)' &&
        operation.stockArrayPushApply
    )
  const closed = run()
  assert.ok(stockApply(closed))
  assert.ok(closed.certificate && closed.source?.includes('pushFromApplyArguments'), JSON.stringify(closed.refusals))
  assert.equal(stockApply(run('Array.prototype.push = function () { return 0; };')), false)
  assert.equal(stockApply(run('', 'appendChildren ? save() : { push() { return 0; } }')), false)
})

test('a direct strided append relay retains its own original entry carrier', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const inspect = (extra: string) => {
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
        function run() {
          const slots = [];
          let next = 0;
          function append(record, lane) { slots[next++] = record; slots[next++] = lane; }
          function forward(record, lane) { append(record, lane); }
          function drain() {
            for (var end = next, i = next = 0; i < end;) {
              var payload = slots[i]; slots[i++] = null;
              var priority = slots[i]; slots[i++] = null;
              console.log(payload === left.current, priority);
            }
          }
          function make(lane) { return { state: lane, next: null }; }
          /** @returns {any} */ function relayRecord() { return make(3); }
          const left = { current: null };
          left.current = relayRecord();
          forward(left.current, 7);
          append(make(4), 8);
          ${extra}
          drain();
        }
        run();
      `
        ]
      ])
    })
    const forward = [...result.graph.operations.values()].find(
      (operation) => operation.family === 'allocation' && result.textOfNode(nodeOfOperation(operation.id))?.startsWith('function forward(')
    )
    const original = [...result.graph.operations.values()].find(
      (operation) => operation.family === 'allocation' && result.textOfNode(nodeOfOperation(operation.id)) === '{ state: lane, next: null }'
    )
    assert.ok(forward && original)
    const signature = result.graph.structuralTypes.get(forward.results[0]!.type)?.shape
    assert.ok(signature?.kind === 'signature')
    const slot = signature.call[0]!.parameters[0]!.slot
    const layout = result.graph.structuralTypes.get(slot)?.shape
    return {
      result,
      originalIsHeld: slot === original.results[0]!.type || (layout?.kind === 'union' && layout.members.includes(original.results[0]!.type))
    }
  }
  const positive = inspect('')
  assert.ok(positive.result.source, JSON.stringify(positive.result.refusals))
  assert.equal(positive.originalIsHeld, true)
  assert.equal(inspect("forward(JSON.parse('{}'), 7);").originalIsHeld, false)
})

test('a JS function allocates a returned empty array in the same layout as its populated return', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    function target(label, rest) { return { label, rest }; }
    function gather(cursor) {
      for (var entries = []; cursor !== null;) {
        entries.push({ label: cursor.label });
        if (cursor.label === 'root') return entries;
        cursor = cursor.rest;
      }
      return [];
    }
    const first = gather(target('root', null)), second = gather(null);
    second.push({ label: 'own' });
    console.log(first[0].label, second[0].label, first === second);`
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  const returnedType = (text: string) =>
    [...result.graph.operations.values()].find(
      (operation) =>
        operation.family === 'control' && operation.form === 'return' && result.textOfNode(nodeOfOperation(operation.id)) === text
    )?.operands[0]?.type
  const populated = returnedType('return entries;')
  assert.ok(populated)
  assert.equal(returnedType('return [];'), populated)
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
})

test('a JS function returns the saved mutable array in the original storage layout', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const run = (annotation: string) =>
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
          let pending = null;
          ${annotation}
          function take() {
            const saved = pending;
            pending = null;
            return saved;
          }
          function push(node, name, props) {
            if (pending === null) pending = [];
            pending.push(node, name, props);
          }
          push({state: 2}, 'id', {value: true});
          const output = take();
          console.log(output === null ? 0 : output.length);`
        ]
      ])
    })
  const result = run('')
  const take = result.irBodies?.find((body) => body.functionName === 'take')
  const abi = take?.abi?.result
  assert.ok(abi?.kind === 'optional' && abi.payload.kind === 'array-object')
  const element = abi.payload.element
  assert.ok(element.kind === 'tagged-union', JSON.stringify(element))
  assert.deepEqual(element.arms.map((arm) => arm.value.kind).sort(), ['record', 'record', 'string'])
  const returnBlock = [...take!.blocks.values()].find((block) => block.terminator.kind === 'return')
  assert.ok(returnBlock)
  assert.equal(
    returnBlock.operations.some(
      (operation) => operation.kind === 'convert' && operation.conversionUse.includes('->optional(array-object(undefined')
    ),
    false
  )
  const call = [...result.graph.operations.values()].find((operation) => result.textOfNode(nodeOfOperation(operation.id)) === 'take()')
  const callType = call?.results[0]?.type
  assert.ok(callType)
  const callShape = result.graph.structuralTypes.get(callType)?.shape
  assert.ok(callShape?.kind === 'union')
  assert.ok(
    callShape.members.some((member) => {
      const shape = result.graph.structuralTypes.get(member)?.shape
      return shape?.kind === 'array' && result.graph.structuralTypes.get(shape.element)?.shape.kind === 'union'
    })
  )

  const stated = run('/** @returns {undefined[] | null} */')
  const statedAbi = stated.irBodies?.find((body) => body.functionName === 'take')?.abi?.result
  assert.ok(statedAbi?.kind === 'optional' && statedAbi.payload.kind === 'array-object')
  assert.equal(statedAbi.payload.element.kind, 'undefined')
})

test('an inferred empty-array floor cannot determine an open array return ABI', () => {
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
        var pending = null;
        function take() {
          var saved = pending;
          pending = null;
          return Math.random() > 0.5 ? saved : null;
        }
        function append() {
          if (pending === null) pending = [];
          pending.push(JSON.parse("1"), 'tag', {prop:1});
        }
        append();
        var output = take();
        console.log(output?.length);`
      ]
    ])
  })
  assert.ok(result.refusals.some((refusal) => refusal.key === 'census:collection:array-element-unresolved'))
  assert.ok(
    [...result.graph.structuralTypes.values()].some(
      ({ shape }) => shape.kind === 'unresolved' && shape.reason === 'array-return-storage-unresolved'
    )
  )
  assert.ok(!result.refusals.some((refusal) => refusal.key.includes('->optional(array-object(undefined')))
})

test('a complete family of populated arrays uses the payload written after an erased helper', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const run = (other: string, returnAnnotation = '', consume = '', beforeCommit = '') =>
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
          let concurrent = null, hydration = null, recoverable = null;
          /** @returns {any} */
          function capture(value) { return { value, source: null, stack: 'snapshot' }; }
          function produce(current, walk) {
            let issue = Error('issue');
            issue = capture(issue);
            if (concurrent === null) concurrent = [issue];
            else concurrent.push(issue);
            for (; walk--; ) {
              issue = current.stateNode;
              if (issue.kind) console.log(issue.kind);
            }
          }
          function hydrateIssue(value) {
            if (hydration === null) hydration = [value];
            else hydration.push(value);
          }
          ${returnAnnotation}
          function pullHydration() {
            const queued = hydration;
            if (queued !== null) {
              if (recoverable === null) recoverable = queued;
              else recoverable.push.apply(recoverable, queued);
              hydration = null;
            }
            return queued;
          }
          function commit() {
            let saved = 2;
            saved = concurrent;
            const previous = recoverable;
            recoverable = saved;
            if (previous !== null) {
              if (recoverable === null) recoverable = previous;
              else recoverable.push.apply(recoverable, previous);
            }
            return recoverable;
          }
          produce({stateNode: {kind: 'foreign'}}, 1);
          hydrateIssue(${other});
          console.log(pullHydration()?.length);
          ${beforeCommit}
          console.log(commit()?.length);
          ${consume}`
        ]
      ])
    })
  const layouts = (result: ReturnType<typeof run>) =>
    [...result.graph.operations.values()].flatMap((operation) => {
      if (operation.family !== 'allocation') return []
      const source = result.textOfNode(nodeOfOperation(operation.id))
      return source?.startsWith('[') && source.endsWith(']') ? [result.graph.structuralTypes.get(operation.shape)?.shape] : []
    })
  const good = run("capture(Error('hydrate'))")
  const [first, second] = layouts(good)
  assert.ok(first?.kind === 'array' && second?.kind === 'array')
  assert.equal(first.element, second.element)
  const applyCalls = (result: ReturnType<typeof run>) =>
    [...result.graph.operations.values()].filter(
      (operation) =>
        operation.family === 'invocation' && result.textOfNode(nodeOfOperation(operation.id))?.startsWith('recoverable.push.apply(')
    )
  const stockApply = applyCalls(good)
  assert.equal(stockApply.length, 2)
  assert.ok(stockApply.every((operation) => operation.family === 'invocation' && operation.stockArrayPushApply))
  let pushMembers = 0
  for (const operation of good.graph.operations.values()) {
    if (operation.family !== 'property' || good.textOfNode(nodeOfOperation(operation.id)) !== 'recoverable.push') continue
    pushMembers++
    const type = operation.results[0]?.type
    const signature = type && good.graph.structuralTypes.get(type)?.shape
    assert.ok(signature && signature.kind === 'signature')
    const rest = good.graph.structuralTypes.get(signature.call[0]!.parameters[0]!.type)?.shape
    assert.ok(rest?.kind === 'array')
    assert.equal(rest.element, first.element)
  }
  assert.equal(pushMembers, 2)
  const copy = [...good.graph.operations.values()].find(
    (operation) => operation.family === 'binding' && good.textOfNode(nodeOfOperation(operation.id)) === 'recoverable = saved'
  )
  assert.ok(copy)
  assert.ok(!good.refusals.some((row) => row.owner === copy.id))
  const arrays = (good.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap((block) => block.operations))
  const elementOf = (matches: (text: string) => boolean) => {
    const allocation = arrays.find((operation) => {
      if (operation.kind !== 'allocate-array-object') return false
      const source = good.textOfNode(nodeOfOperation(operationOfResult(operation.lineage)))
      return source !== null && matches(source)
    })
    assert.ok(allocation?.kind === 'allocate-array-object' && allocation.result.representation.kind === 'array-object')
    return representationKey(allocation.result.representation.element)
  }
  assert.equal(
    elementOf((source) => source.startsWith('concurrent.push(')),
    elementOf((source) => source.startsWith('[') && source !== '[value]')
  )
  const returnLayout = (result: ReturnType<typeof run>) =>
    result.irBodies?.find((body) => body.functionName === 'pullHydration')?.abi?.result
  const returned = returnLayout(good)
  assert.ok(returned?.kind === 'optional' && returned.absence === 'null' && returned.payload.kind === 'array-object')
  assert.equal(
    representationKey(returned.payload.element),
    elementOf((source) => source === '[value]')
  )
  assert.ok(good.source, JSON.stringify([...good.diagnostics.diagnostics, ...good.refusals, ...good.emissionRefusals]))

  const relayed = run(
    "capture(Error('hydrate'))",
    '',
    `function finish(errors) { console.log(errors?.length); }
     function ready(errors) { finish(errors); }
     ready(recoverable);
     (ready.bind(null, recoverable))();`
  )
  for (const name of ['ready', 'finish']) {
    const body = relayed.irBodies?.find((body) => body.functionName === name)
    const argument = body?.abi?.parameters[0]?.value
    assert.ok(argument?.kind === 'optional' && argument.absence === 'null' && argument.payload.kind === 'array-object')
    assert.equal(representationKey(argument.payload.element), representationKey(returned.payload.element))
  }
  assert.ok(relayed.source, JSON.stringify([...relayed.diagnostics.diagnostics, ...relayed.refusals, ...relayed.emissionRefusals]))

  const stated = returnLayout(run("capture(Error('hydrate'))", '/** @returns {Array<any> | null} */'))
  assert.ok(stated?.kind === 'optional' && stated.payload.kind === 'array-object')
  assert.equal(stated.payload.element.kind, 'dynamic')

  const incompatible = run("JSON.parse('4')")
  const opaque = returnLayout(incompatible)
  assert.ok(opaque?.kind === 'optional' && opaque.payload.kind === 'array-object')
  assert.equal(opaque.payload.element.kind, 'dynamic')
  for (const overwrite of [
    'recoverable.push = function (...entries) { return entries.length };',
    'Array.prototype.push = function (...entries) { return entries.length };',
    'recoverable = { push() { return 0 } };'
  ]) {
    const replaced = applyCalls(run("capture(Error('hydrate'))", '', '', overwrite))
    assert.equal(replaced.length, 2)
    assert.ok(replaced.every((operation) => operation.family === 'invocation' && !operation.stockArrayPushApply))
  }
})

test('a same-family Array element writeback preserves its callers’ shared physical heap layout', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const build = (writeback: string) =>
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
        function push(heap, node) { heap.push(node); }
        function peek(heap) { return heap.length === 0 ? null : heap[0]; }
        function pop(heap) {
          const first = heap[0], last = heap.pop();
          if (last !== first) heap[0] = ${writeback};
          return first;
        }
        const tasks = [], timers = [];
        function schedule(callback, id) {
          const task = { id, callback };
          if (id > 1) push(timers, task);
          else push(tasks, task);
        }
        schedule(() => console.log('later'), 2);
        schedule(() => console.log('now'), 1);
        push(tasks, 'sentinel');
        const pending = peek(timers);
        if (pending !== null) {
          pop(timers);
          push(tasks, pending);
        }
        console.log(Boolean(peek(tasks)));
      `
        ]
      ])
    })
  const result = build('last')
  const heaps = result.irBodies?.filter((body) => ['push', 'peek', 'pop'].includes(body.functionName ?? ''))
  assert.equal(heaps?.length, 3)
  const carriers = heaps.map((body) => body.abi?.parameters[0]?.value)
  assert.ok(carriers.every((carrier) => carrier?.kind === 'array-object' && carrier.element.kind !== 'dynamic'))
  assert.deepEqual(carriers[0], carriers[1])
  assert.deepEqual(carriers[0], carriers[2])
  const foreign = build('unknownValue()')
  assert.ok(
    foreign.refusals.some(
      (refusal) => refusal.key === 'census:collection:array-element-unresolved' && refusal.reason.includes('unknownValue()')
    )
  )
})

test('a sealed record array projects the declared Array rest slot beyond its checker writer', () => {
  const entry = resolve('test/fixtures/inferred-array-publication.ts')
  const source = `const first = { event: 1, listeners: [{ instance: null }] };
    const second = { event: 2, listeners: [{ instance: "node" }] };
    declare const queue: (typeof first)[];
    declare const replaced: { push(...items: (typeof first)[]): number };
    queue.push(second);
    replaced.push(second);`
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, strict: true, types: [] }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === entry ? ts.createSourceFile(name, source, version, true) : original(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const file = program.getSourceFile(entry)!
  const checker = program.getTypeChecker()
  const writers = file.statements.slice(0, 2).map((statement) => {
    assert.ok(ts.isVariableStatement(statement))
    const writer = statement.declarationList.declarations[0]?.initializer
    assert.ok(writer && ts.isObjectLiteralExpression(writer))
    return writer
  })
  const members = file.statements.slice(4).map((statement) => {
    assert.ok(ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression))
    return statement.expression.expression
  })
  // Isolate structural transport of an already authenticated family. The
  // checker method deliberately still names only its first record element.
  const collections = {
    ...emptyCollectionBindingCensus,
    arrayParameterElementAt: (node: ts.Node) =>
      members.some((member) => ts.isPropertyAccessExpression(member) && member.expression === node) ? checker.getAnyType() : null,
    recordArrayWritersAt: (node: ts.Node) =>
      members.some((member) => ts.isPropertyAccessExpression(member) && member.expression === node) ? writers : null
  }
  const table = createStructuralTypeTable()
  const mapper = createStructuralMapper(
    checker,
    createIdentityTable(program, checker),
    table,
    undefined,
    undefined,
    undefined,
    undefined,
    collections
  )
  const projected = mapper.evolvingArrayMemberTypeAt(members[0]!)
  assert.ok(projected)
  const method = table.get(projected).shape
  assert.ok(method.kind === 'signature')
  const parameter = method.call[0]?.parameters[0]
  assert.ok(parameter?.rest)
  assert.equal(parameter.type, parameter.slot)
  const rest = table.get(parameter.slot).shape
  assert.ok(rest.kind === 'array')
  const element = table.get(rest.element).shape
  assert.ok(element.kind === 'union')
  assert.equal(element.members.length, 2)
  assert.equal(mapper.evolvingArrayMemberTypeAt(members[1]!), null)
})

test('an inferred array keeps its alias write-set carrier at concrete earlier checker reads', () => {
  const entry = resolve('test/fixtures/inferred-array-publication.ts')
  const source = `function create() {
    const values = [];
    for (let index = 0; index < 3; index++) values[index] = 0;
    return { values: values };
  }
  const state = create();
  function write(index: number, value: number | undefined) { state.values[index] = value }
  write(0, undefined);
  const alias = state.values;
  alias[0];
  let position = 0;
  const first = []; first[position] = 1;
  const second = []; second[position] = 'x';
  function mutate(items) { items[position] = undefined }
  mutate(first); mutate(second);
  const stated: number[] = [];
  stated.push(1);`
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, strict: true }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === resolve(entry) ? ts.createSourceFile(name, source, version, true) : original(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const file = program.getSourceFile(entry)!
  const checker = program.getTypeChecker()
  const flow = indexValueFlow(checker, [file], wholeProgram)
  const collections = censusCollectionBindings(checker, [file], wholeProgram, emptyParameterBindingCensus, flow)
  const declarations: ts.VariableDeclaration[] = []
  const reads: ts.Identifier[] = []
  const walk = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node)) declarations.push(node)
    if (ts.isIdentifier(node) && ts.isPropertyAssignment(node.parent) && node.parent.initializer === node) reads.push(node)
    ts.forEachChild(node, walk)
  }
  walk(file)
  const declaration = declarations.find((item) => item.name.getText() === 'values')!
  const read = reads[0]!
  assert.equal(checker.typeToString(checker.getTypeAtLocation(read)), 'number[]')
  const census = collections.arrayElementForOwner(declaration)
  assert.ok(census)
  assert.equal(checker.typeToString(census), 'number | undefined')
  const typeAt = (node: ts.Node) => checker.getTypeAtLocation(node)
  assert.equal(inferredArrayElementAt(checker, collections, typeAt, declaration), census)
  assert.equal(inferredArrayElementAt(checker, collections, typeAt, declaration.initializer!), census)
  assert.equal(inferredArrayElementAt(checker, collections, typeAt, read), census)
  const alias = declarations.find((item) => item.name.getText() === 'alias')!
  assert.equal(collections.arrayElementForOwner(alias), census)
  assert.equal(collections.arrayElementForRead(alias.initializer as ts.Expression), census)
  assert.equal(inferredArrayElementAt(checker, collections, typeAt, alias), census)
  const table = createStructuralTypeTable()
  const mapper = createStructuralMapper(
    checker,
    createIdentityTable(program, checker),
    table,
    undefined,
    undefined,
    undefined,
    undefined,
    collections
  )
  const record = table.get(mapper.typeAt(read.parent.parent)).shape
  assert.equal(record.kind, 'object')
  if (record.kind === 'object') {
    const member = record.members.find((item) => item.key.kind === 'string' && item.key.value === 'values')
    assert.ok(member)
    assert.equal(member.type, mapper.typeAt(read))
    assert.equal(member.type, mapper.typeAt(alias.initializer!))
  }
  const first = declarations.find((item) => item.name.getText() === 'first')!
  const second = declarations.find((item) => item.name.getText() === 'second')!
  const shared = collections.arrayElementForOwner(first)
  assert.ok(shared)
  assert.equal(collections.arrayElementForOwner(second), shared)
  assert.equal(checker.typeToString(shared), 'string | number | undefined')
  const stated = declarations.find((item) => item.name.getText() === 'stated')!
  assert.equal(inferredArrayElementAt(checker, collections, typeAt, stated), null)
  assert.equal(inferredArrayElementAt(checker, collections, typeAt, stated.name), null)
})
