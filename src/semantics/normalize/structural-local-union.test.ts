import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { compile } from '../../compiler.js'
import { nodeOfOperation, operationOfResult } from '../../identity/ids.js'
import { createStructuralTypeTable } from '../model/structural-type-table.js'
import { createLocalUnionResolver } from './structural-local-union.js'
import { isStructuralOwnCallableInvocationCandidate } from './structural-callable.js'
import { emptyParameterBindingCensus } from './parameter-bindings.js'
import { indexValueFlow } from './flow/value-flow.js'
import { wholeProgram } from './reachability.js'
import { sourceBindingValuesOf } from './flow/value-provenance.js'

test('a condition can replace a reused local with a field array before indexing it', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const compileWithItems = (items: string) => {
    const source = `// @ts-nocheck
    export {};
    function walk(node) {
      var cursor = node.tag;
      if (cursor === 0 && ((cursor = node.queue), cursor !== null && ((cursor = cursor.items), cursor !== null))) {
        for (var index = 0; index < cursor.length; index++) console.log(cursor[index]);
      }
      cursor = node.child;
      console.log(cursor.value);
    }
    walk({ tag: 0, queue: { items: ${items} }, child: { value: 5 } });`
    return compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([[entry, source]])
    })
  }
  const elementReceiversOf = (result: ReturnType<typeof compile>) =>
    (result.irBodies ?? []).flatMap((body) =>
      [...body.blocks.values()].flatMap((block) =>
        block.operations.flatMap((operation) =>
          operation.kind === 'get' && operation.lineage.includes('|ElementAccessExpression|')
            ? [operation.receiver.representation.kind]
            : []
        )
      )
    )
  const present = compileWithItems('[42]')
  assert.ok(present.source, JSON.stringify(present.refusals))
  assert.deepEqual(elementReceiversOf(present), ['array-object'])
  const absent = compileWithItems('null')
  assert.ok(absent.source, JSON.stringify(absent.refusals))
  assert.deepEqual(elementReceiversOf(absent), [])
})

test('an inferred single-write snapshot keeps the recovered carrier of its field read', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const options = { allowJs: true, checkJs: true, noLib: true }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === entry
      ? ts.createSourceFile(
          name,
          `export {}; function run(owner) { var saved = owner.field; return saved; } run({ field: 1 });`,
          version,
          true
        )
      : original(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const file = program.getSourceFile(entry)!
  const checker = program.getTypeChecker()
  const block = file.statements.find(ts.isFunctionDeclaration)!.body!
  const declaration = (block.statements[0] as ts.VariableStatement).declarationList.declarations[0]!
  const read = (block.statements[1] as ts.ReturnStatement).expression!
  const table = createStructuralTypeTable()
  const number = table.intern({ kind: 'primitive', primitive: 'number' })
  const dynamic = table.intern({ kind: 'primitive', primitive: 'any' })
  const resolver = createLocalUnionResolver(
    checker,
    table,
    emptyParameterBindingCensus,
    indexValueFlow(checker, [file], wholeProgram),
    (node) => (node === declaration.initializer ? number : dynamic)
  )
  assert.equal(resolver.typeAt(declaration), number)
  assert.equal(resolver.typeAt(read), number)
})

test('a null-seeded local keeps a genuine dynamic writer at the storage boundary', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const options = { allowJs: true, checkJs: true, noLib: true, strict: true }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === entry
      ? ts.createSourceFile(
          name,
          'export {}; function run(state, enabled) { var saved; var next = (saved = null); if (enabled) saved = state; return saved; }',
          version,
          true
        )
      : original(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const file = program.getSourceFile(entry)!
  const checker = program.getTypeChecker()
  const statements = file.statements.find(ts.isFunctionDeclaration)!.body!.statements
  const local = (statements[0] as ts.VariableStatement).declarationList.declarations[0]!
  const read = (statements[3] as ts.ReturnStatement).expression!
  const table = createStructuralTypeTable()
  const nil = table.intern({ kind: 'primitive', primitive: 'null' })
  const dynamic = table.intern({ kind: 'primitive', primitive: 'any' })
  const resolver = createLocalUnionResolver(
    checker,
    table,
    { ...emptyParameterBindingCensus, typeAt: (node) => (node === local ? checker.getNullType() : null) },
    indexValueFlow(checker, [file], wholeProgram),
    (node) => (node.kind === ts.SyntaxKind.NullKeyword ? nil : dynamic)
  )
  assert.equal(resolver.typeAt(local), dynamic)
  assert.equal(resolver.typeAt(read), dynamic)
})

test('a fresh copy local uses the exact preceding assignment to a replacement alias', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const options = { allowJs: true, checkJs: true, noLib: true }
  const build = (intervening: string, erasedPayload = false) => {
    const host = ts.createCompilerHost(options)
    const original = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry
        ? ts.createSourceFile(
            name,
            `
            export {};
            function apply(queue, update, replace) {
              var current = queue;
              var state = queue.baseState;
              for (let i = 0; i < 2; ++i) {
                switch (update.tag) {
                  case 1:
                    current = update.payload;
                    ${intervening}
                    state = current;
                    break;
                  default:
                    state = Object.assign({}, state, update.payload);
                }
              }
              return state;
            }
          `,
            version,
            true
          )
        : original(name, version, ...rest)
    const program = ts.createProgram([entry], options, host)
    const file = program.getSourceFile(entry)!
    const block = file.statements.find(ts.isFunctionDeclaration)!.body!
    const declaration = (block.statements[1] as ts.VariableStatement).declarationList.declarations[0]!
    const table = createStructuralTypeTable()
    const initial = table.intern({ kind: 'primitive', primitive: 'null' })
    const dynamic = table.intern({ kind: 'primitive', primitive: 'any' })
    const payload = table.intern({ kind: 'object', members: [], index: [], membersDropped: false })
    const copy = table.intern({ kind: 'object', members: [], index: [], membersDropped: false, standIn: true })
    const resolver = createLocalUnionResolver(
      program.getTypeChecker(),
      table,
      emptyParameterBindingCensus,
      indexValueFlow(program.getTypeChecker(), [file], wholeProgram),
      (node) => {
        if (node === declaration.initializer) return initial
        if (!erasedPayload && ts.isPropertyAccessExpression(node) && node.getText() === 'update.payload') return payload
        return dynamic
      },
      undefined,
      undefined,
      (node) => (node.getText() === 'update.payload' ? payload : null),
      undefined,
      undefined,
      (node) => (ts.isCallExpression(node) && node.expression.getText() === 'Object.assign' ? copy : null)
    )
    const type = resolver.typeAt(declaration)
    assert.ok(type)
    const shape = table.get(type).shape
    assert.ok(shape.kind === 'union')
    return { members: new Set(shape.members), initial, payload, copy, dynamic }
  }
  const exact = build('')
  assert.deepEqual(exact.members, new Set([exact.initial, exact.payload, exact.copy]))
  const erased = build('', true)
  assert.deepEqual(erased.members, new Set([erased.initial, erased.payload, erased.copy]))
  const open = build('if (replace) current = queue.unknown;')
  assert.ok(open.members.has(open.dynamic))
})

test('a JS cell holds a concrete property write whose checker view still names the initializer', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    const shared = { saved: null };
    function change(enabled) { if (enabled) shared.saved = { items: ['kept'] }; }
    function commit(flag) {
      var reused = flag === 1;
      if (reused) {
        reused = shared.saved;
        shared.saved = null;
        try { change(false); } finally { shared.saved = reused; }
      }
    }
    change(true);
    commit(1);
    if (shared.saved?.items[0] !== 'kept') throw new Error('restore');`
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
})

test('a JS cell stores a native record alongside a boolean even if the record has an unknown field', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    /** @type {{payload: unknown, label: number}} */
    const descriptor = { payload: JSON.parse('1'), label: 7 };
    const shared = { saved: null };
    function change(enabled) { if (enabled) shared.saved = descriptor; }
    function commit(flag) {
      var reused = flag === 1;
      if (reused) {
        reused = shared.saved;
        shared.saved = null;
        try { change(false); } finally { shared.saved = reused; }
      }
    }
    change(true);
    commit(1);
    if (shared.saved?.label !== 7) throw new Error('restore');`
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
})

test('a JS cursor stores the executable record arms of its recursive property writes', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const run = (extraWrite: string) =>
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
          function init(owner) { owner.queue = {first:null, last:null, state:owner.state}; }
          function item(lane) { return {lane, tag:0, next:null}; }
          function append(owner, incoming) {
            var cursor = owner.queue, peer = owner.peer;
            if (null !== peer && ((peer = peer.queue), cursor === peer)) {
              var first = null, last = null;
              cursor = cursor.first;
              if (null !== cursor) {
                do {
                  var clone = {lane:cursor.lane, tag:cursor.tag, next:null};
                  null === last ? (first = last = clone) : (last = last.next = clone);
                  cursor = cursor.next;
                  ${extraWrite}
                } while (null !== cursor);
              }
              null === last ? (first = last = incoming) : (last = last.next = incoming);
              cursor = {first: first, last: last, state:peer.state};
              owner.queue = cursor;
              return;
            }
            var tail = cursor.last;
            null === tail ? (cursor.first = incoming) : (tail.next = incoming);
            cursor.last = incoming;
          }
          const current={state:0,queue:null,peer:null};
          init(current);
          append(current,item(1));
          const work={state:0,queue:current.queue,peer:current};
          append(work,item(2));
          console.log(work.queue.first.lane,work.queue.last.lane);`
        ]
      ])
    })
  const exact = run('')
  const cursorStore = (compiled: ReturnType<typeof run>) =>
    [...compiled.graph.operations.values()].find(
      (operation) =>
        operation.family === 'binding' &&
        operation.action === 'write' &&
        compiled.textOfNode(nodeOfOperation(operation.id)) === 'cursor = cursor.first'
    )
  const store = cursorStore(exact)
  assert.ok(store)
  assert.equal(
    exact.refusals.some((row) => row.stage === 'certify' && row.owner === store.id),
    false
  )
  const write = (exact.irBodies ?? [])
    .flatMap((body) => [...body.blocks.values()].flatMap((block) => block.operations))
    .find((operation) => operation.kind === 'binding-write' && operationOfResult(operation.lineage) === store.id)
  assert.ok(write?.kind === 'binding-write')
  const carrier = write.value.representation
  assert.ok(carrier.kind === 'optional' && carrier.absence === 'null' && carrier.payload.kind === 'tagged-union')
  assert.equal(carrier.payload.arms.length, 2)
  assert.ok(carrier.payload.arms.every(({ value }) => value.kind === 'record' || value.kind === 'native-record-ref'))
  for (const [field, text] of [
    ['first', 'first: first'],
    ['last', 'last: last']
  ]) {
    const install = [...exact.graph.operations.values()].find((operation) => exact.textOfNode(nodeOfOperation(operation.id)) === text)
    assert.ok(install?.family === 'property' && install.internalMethod === 'define-own-property')
    const receiver = exact.graph.structuralTypes.get(install.operands.find((operand) => operand.role === 'receiver')!.type)?.shape
    assert.equal(receiver?.kind, 'object')
    if (receiver?.kind !== 'object') continue
    const slot = receiver.members.find((member) => member.key.kind === 'string' && member.key.value === field)
    assert.ok(slot)
    const source = install.operands.find((operand) => operand.role === 'value')?.type
    assert.ok(source)
    const possible = exact.graph.structuralTypes.get(source)?.shape
    const storage = exact.graph.structuralTypes.get(slot.type)?.shape
    const admitted = new Set(storage?.kind === 'union' ? storage.members : [slot.type])
    assert.ok(
      (possible?.kind === 'union' ? possible.members : [source]).every((arm) => admitted.has(arm)),
      text
    )
  }
  const open = run("cursor = JSON.parse('{}');")
  const openStore = cursorStore(open)
  assert.ok(openStore)
  assert.ok(open.refusals.some((row) => row.stage === 'certify' && row.owner === openStore.id))
})

test('binding reads use the physical arm of reaching writes before later stores change the cell', () => {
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
function walk(update) {
  let answer = 0;
  do {
    var mask = update.mask & 31;
    if ((mask & 1) === mask) {
      mask = { value: 7 };
      answer += mask.value;
    } else answer += mask & 2;
    update = update.next;
  } while (update !== null);
  return answer;
}
function configure(flag, value) {
  value = 1;
  flag && (value |= 24);
  const mode = value;
  value = { tag: true };
  return value.tag ? mode : 0;
}
if (walk({ mask: 1, next: { mask: 2, next: null } }) !== 9 || configure(true, 'input') !== 25)
  throw new Error('reaching binding value');`
      ]
    ])
  })
  assert.deepEqual(result.diagnostics.diagnostics, [])
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
})

test('a later arithmetic assignment does not mix a queue cursor into the numeric read', () => {
  const entry = resolve('test/runtime/js-field-seeded-null-holds-every-later-write.runtime.js')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    statedModuleSet: true,
    javaScriptSources: true,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
        export {};
        function allocate(lane) { return {lane, next:null}; }
        function process(queue, pending, lane) {
          var lastBaseUpdate=queue.last;
          if (pending!==null) {
            const firstPendingUpdate=pending;
            null === lastBaseUpdate ? queue.first=firstPendingUpdate : lastBaseUpdate.next=firstPendingUpdate;
            lastBaseUpdate=pending;
          }
          if (queue.first!==null) {
            lastBaseUpdate=0;
            lastBaseUpdate |= lane;
            return lastBaseUpdate + 1;
          }
          return 0;
        }
        const a=allocate(1), b=allocate(2);
        b.next=b;
        const queue={first:a,last:a};
        if (process(queue,b,7)!==8 || a.next!==b) throw new Error('queue cursor');`
      ]
    ])
  })
  assert.ok(result.source, JSON.stringify([...result.refusals, ...result.emissionRefusals]))
  const write = (result.irBodies ?? [])
    .flatMap((body) => [...body.blocks.values()].flatMap((block) => block.operations))
    .find(
      (operation) =>
        operation.kind === 'set' && result.textOfNode(nodeOfOperation(operationOfResult(operation.lineage))) === 'lastBaseUpdate.next'
    )
  assert.equal(write?.kind, 'set')
  assert.ok(write?.kind === 'set' && write.receiver.representation.kind === 'native-record-ref')
})

test('only stores which survive a loop backedge can reach an earlier local read', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const values = (publish: string) => {
    const source = `export {};
      function run(flag, recover, retry) {
        let phase = flag;
        do {
          if (phase) { phase = false; continue; }
          phase = 42;
          if (recover) { ${publish} }
          phase = false;
          if (retry) continue;
          break;
        } while (true);
      }
      run(true, true, true);
    `
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, checkJs: true, strict: true, types: [] }
    const host = ts.createCompilerHost(options)
    const original = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry ? ts.createSourceFile(name, source, version, true, ts.ScriptKind.JS) : original(name, version, ...rest)
    const program = ts.createProgram([entry], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const flow = indexValueFlow(checker, [file], wholeProgram)
    let read: ts.Identifier | undefined
    const visit = (node: ts.Node): void => {
      if (ts.isIfStatement(node) && ts.isIdentifier(node.expression) && node.expression.text === 'phase') read = node.expression
      ts.forEachChild(node, visit)
    }
    visit(file)
    assert.ok(read)
    const declaration = flow.targetOf(read)?.declaration
    assert.ok(declaration && ts.isVariableDeclaration(declaration))
    return new Set(sourceBindingValuesOf(checker, flow, declaration, undefined, read)?.map((value) => value.getText()))
  }
  assert.deepEqual(values('phase = [];'), new Set(['flag', 'false']))
  assert.ok(values('phase = []; if (retry) continue;').has('[]'))
  assert.ok(values('try { phase = []; throw 1; } catch { if (retry) continue; }').has('[]'))
  assert.ok(values('phase = []; escape: { if (retry) break escape; } if (retry) continue;').has('[]'))
  assert.deepEqual(
    values('recovering: { phase = []; switch (retry) { case true: break recovering; } } phase = false; if (retry) continue;'),
    new Set(['flag', 'false'])
  )
  assert.ok(values('escape: { phase = []; switch (retry) { case true: break escape; } phase = false; } if (retry) continue;').has('[]'))
  assert.ok(values('phase = []; if (retry) break unknownLabel;').has('[]'))
})

test('a loop Boolean read selects its complete primitive domain from mixed local storage', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const check = (beforeReset: string) => {
    const source = `// @ts-nocheck
      export {};
      function render(shouldTimeSlice, lanes, recovered) {
        let phase = shouldTimeSlice;
        let exitStatus = 2;
        do {
          if (phase && lanes > 2) {
            phase = false;
            continue;
          }
          if (exitStatus === 2) {
            phase = lanes;
            if (phase > 0) {
              recovery: {
                if (lanes === 3) break recovery;
                phase = [new Error('recoverable')];
                console.log(phase.length);
                ${beforeReset}
              }
              phase = false;
              if (recovered && exitStatus === 2) {
                exitStatus = 3;
                continue;
              }
            }
          }
          finished: {
            phase = exitStatus;
            switch (phase) { case 4: break finished; }
            console.log(phase);
          }
          break;
        } while (true);
      }
      render(true, 5, true);
      render(false, 1, false);`
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([[entry, source]])
    })
    const line = source.split('\n').findIndex((text) => text.includes('if (phase &&')) + 1
    const bindings = [...result.graph.operations.values()].filter((operation) => operation.family === 'binding')
    const storage = bindings.find((operation) => result.textOfNode(nodeOfOperation(operation.id)) === 'phase = shouldTimeSlice')
    const read = bindings.find((operation) => {
      const location = nodeOfOperation(operation.id)
      return result.textOfNode(location) === 'phase' && result.locationOfNode(location)?.line === line
    })
    assert.ok(storage?.results[0] && read?.results[0])
    return {
      storage: result.representations.plan.selected.get(storage.results[0].id),
      read: result.representations.plan.selected.get(read.results[0].id)
    }
  }
  const { storage, read } = check('')
  assert.ok(storage?.kind === 'tagged-union' && storage.arms.some(({ value }) => value.kind === 'array-object'))
  assert.deepEqual(read, { kind: 'scalar', domain: 'boolean' })
  const carried = check('if (lanes === 1) { exitStatus = 3; continue; }').read
  assert.ok(carried?.kind === 'tagged-union' && carried.arms.some(({ value }) => value.kind === 'array-object'))
})

test('a recurrence local stores the exact alias input before a later alias overwrite', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const build = (before: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        function task(id) { return {id, next: null}; }
        function createQueue() { return {lastBaseUpdate: null, shared: {pending: null}}; }
        function replace(queue, pendingQueue, flag) {
          let scratch = queue.lastBaseUpdate;
          if (pendingQueue !== null) {
            var lastPending = pendingQueue;
            if (scratch !== null) console.log(scratch.id);
            ${before}
            scratch = lastPending;
            lastPending = false;
            console.log(lastPending);
          }
          if (flag) {
            scratch = 0;
            for (let i = 0; i < 3; i++) scratch |= i;
            console.log(scratch);
          }
          queue.lastBaseUpdate = pendingQueue;
        }
        const queue = createQueue();
        replace(queue, task(3), true);
        replace(queue, task(9), false);
      `
        ]
      ])
    })
  const domains = (before: string) => {
    const result = build(before)
    const declaration = [...result.graph.operations.values()].find(
      (operation) => operation.family === 'binding' && result.textOfNode(nodeOfOperation(operation.id)) === 'scratch = queue.lastBaseUpdate'
    )
    assert.ok(declaration?.results[0])
    const representation = result.representations.plan.selected.get(declaration.results[0].id)
    const payload = representation?.kind === 'optional' ? representation.payload : representation
    assert.ok(payload?.kind === 'tagged-union')
    return payload.arms.map(({ value }) => (value.kind === 'scalar' ? value.domain : value.kind)).sort()
  }
  assert.deepEqual(domains(''), ['number', 'record'])
  assert.deepEqual(domains('lastPending = false;'), ['boolean', 'number', 'record'])
})

test('a numeric recurrence keeps cloned nodes in the same local binding’s earlier storage', () => {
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
        function make(lane) {
          return { lane, tag: 0, payload: null, callback: function complete() { return 1; }, next: null };
        }
        function copy(owner, captured) {
          let queue = owner.queue, compare = owner.peer;
          if (compare !== null && (compare = compare.queue) === queue) {
            let first = null, last = null;
            queue = queue.first;
            if (queue !== null) {
              do {
                const clone = {lane: queue.lane, tag: queue.tag, payload: queue.payload, callback: null, next: null};
                if (last === null) first = last = clone;
                else last = last.next = clone;
                queue = queue.next;
              } while (queue !== null);
              if (last === null) first = last = captured;
              else last = last.next = captured;
            } else first = last = captured;
            queue = {first: first, last: last, shared: compare.shared};
            owner.queue = queue;
            return;
          }
          const tail = queue.last;
          if (tail) tail.next = captured;
          queue.last = captured;
        }
        let skipped = 0;
        function process(owner, captured, lane) {
          let queue = owner.queue;
          let last = queue.last;
          if (captured !== null) {
            if (last === null) queue.first = captured;
            else last.next = captured;
            last = captured;
          }
          if (queue.first !== null) {
            last = 0;
            do {
              if (lane & 1) last |= lane & 31;
            } while (--lane > 0);
            skipped |= last;
          }
        }
        const old = make(3);
        const root = {queue: {first: old, last: old, shared: 1}};
        const work = {queue: root.queue, peer: root};
        copy(work, make(4));
        process(work, make(5), 7);
        console.log(skipped);`
      ]
    ])
  })
  const binding = [...result.graph.operations.values()].find(
    (operation) =>
      operation.family === 'binding' &&
      operation.action === 'initialize' &&
      result.textOfNode(nodeOfOperation(operation.id)) === 'last = queue.last'
  )
  assert.ok(binding?.family === 'binding')
  const storage = result.projection.placements.get(binding.declaration)?.representation
  assert.ok(storage?.kind === 'optional' && storage.payload.kind === 'tagged-union', JSON.stringify(storage))
  assert.ok(storage.payload.arms.some(({ value }) => value.kind === 'scalar' && value.domain === 'number'))
  assert.ok(storage.payload.arms.filter(({ value }) => value.kind === 'record' || value.kind === 'native-record-ref').length >= 2)
  const reads = [...result.graph.operations.values()]
    .filter((op) => op.family === 'binding' && op.action === 'read' && op.declaration === binding.declaration)
    .map((op) => op.id)
  assert.ok(reads.length >= 2)
  assert.ok(!result.slotDrift.some((entry) => reads.includes(entry.operation)))
})

test('a shared record layout retains allocation identities from every inferred literal initializer', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const source = `// @ts-nocheck
    export {};
    const old = { lane: 2, originalOnly: true, callback: function () {}, next: null };
    const root = { first: old, last: old, shared: 1 };
    function copy(captured, flag) {
      let queue = root, first = null, last = null;
      if (flag) {
        const clone = { lane: 1, callback: null, next: null };
        first = last = clone;
        last.next = captured;
      } else first = last = captured;
      queue = { first: first, last: last, shared: root.shared };
      return queue;
    }
    console.log(copy(old, true).first === old, copy(old, false).last === old);`
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  for (const field of ['first', 'last']) {
    const installs = [...result.graph.operations.values()].filter(
      (operation) =>
        operation.family === 'property' &&
        operation.internalMethod === 'define-own-property' &&
        [`${field}: old`, `${field}: ${field}`].includes(result.textOfNode(nodeOfOperation(operation.id)) ?? '')
    )
    assert.equal(installs.length, 2)
    const homes = new Set(installs.map((install) => install.operands.find((operand) => operand.role === 'receiver')?.type))
    assert.equal(homes.size, 1)
    const home = [...homes][0]
    assert.ok(home)
    const receiver = result.graph.structuralTypes.get(home)?.shape
    assert.ok(receiver?.kind === 'object')
    const slot = receiver.members.find((member) => member.key.kind === 'string' && member.key.value === field)
    assert.ok(slot)
    const storage = result.graph.structuralTypes.get(slot.type)?.shape
    assert.ok(storage?.kind === 'union', JSON.stringify(storage))
    assert.equal(storage.members.filter((member) => result.graph.structuralTypes.get(member)?.shape.kind === 'object').length, 2)
  }
})

test('a guarded array cursor retains its allocation beside later constructor field writes', () => {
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
        let next = null, total = 0;
        function Node(value, alternate, child) {
          this.deletions = null;
          this.alternate = alternate;
          this.child = child;
          this.value = value;
        }
        /** @param {{value:number}} child */
        function queueDeletion(owner, child) { owner.deletions = [child]; }
        function tail() { next = null; }
        const work = new Node(1, { value: 4 }, null);
        const other = new Node(2, null, { value: 5 });
        queueDeletion(work, { value: 3 });
        queueDeletion(other, { value: 6 });
        function selectionRange(select) { return { start: select ? 5 : 0, end: 7 }; }
        function run(flags, input, first, selecting) {
          let root = input.active;
          var cursor = selectionRange(selecting);
          total += cursor.start;
          next = first;
          for (; next !== null; ) {
            root = next;
            if (flags && ((cursor = root.deletions), null !== cursor))
              for (let i = 0; i < cursor.length; i++) total += cursor[i].value;
            if (root.alternate) { cursor = root.alternate; total += cursor.value; }
            else { cursor = root.child; if (cursor !== null) total += cursor.value; }
            tail();
          }
          return total;
        }
        if (run(true, { active: true }, work, true) !== 12 || run(true, { active: true }, other, false) !== 23)
          throw Error('cursor layouts');`
      ]
    ])
  })
  assert.ok(result.source, JSON.stringify([...result.refusals, ...result.emissionRefusals]))
  const body = result.irBodies?.find((body) => body.functionName === 'run')
  assert.ok(body)
  const reads = [...body.blocks.values()].flatMap((block) => block.operations).filter((operation) => operation.kind === 'get')
  const selection = reads.find((op) => result.textOfNode(nodeOfOperation(operationOfResult(op.lineage))) === 'cursor.start')
  assert.ok(selection?.kind === 'get' && selection.receiver.representation.kind === 'record')
  const indexed = reads.find((op) => op.lineage.includes('|ElementAccessExpression|'))
  assert.ok(indexed?.kind === 'get')
  const receiver = indexed.receiver.representation
  assert.ok(receiver.kind === 'optional' && receiver.payload.kind === 'array-object')
  assert.equal(receiver.payload.element.kind, 'record')
})

test('a Number seed and regular compound updates narrow the reads across a loop backedge', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const run = (store: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          let skipped = 0;
          function run(record, pending, limit) {
            var held = record.next;
            if (pending !== null) { held.next = pending; held = pending; }
            if (record.next !== null) {
              held = 0;
              do {
                const lane = record.next.mask & 31;
                ${store}
                if (limit & 1) held |= lane;
              } while (--limit > 0);
              skipped |= held;
            }
          }
          const a = {next: null, mask: 3}, b = {next: a, mask: 1};
          run(b, a, 3);
          if (skipped !== 3) throw new Error('mask');`
        ]
      ])
    })
  const numericOperands = (result: ReturnType<typeof run>) => {
    const reads = [...result.graph.operations.values()].flatMap((op) => {
      if (op.family !== 'computation') return []
      const source = result.textOfNode(nodeOfOperation(op.id))
      const role = source === 'held |= lane' ? 'left' : source === 'skipped |= held' ? 'right' : null
      return role === null ? [] : op.operands.filter((operand) => operand.role === role)
    })
    assert.equal(reads.length, 2)
    return reads.map((read) => result.graph.structuralTypes.get(read.type)?.shape)
  }
  const original = run('')
  const number = { kind: 'primitive', primitive: 'number' }
  assert.deepEqual(numericOperands(original), [number, number])
  assert.ok(original.source, JSON.stringify([...original.refusals, ...original.emissionRefusals]))
  const nonnumeric = run('if (limit > 1) held = pending;')
  assert.ok(numericOperands(nonnumeric).every((shape) => shape?.kind !== 'primitive' || shape.primitive !== 'number'))
})

test('a saved native link retains the prior read when the original slot is cleared', () => {
  const entry = resolve('test/runtime/js-field-seeded-null-holds-every-later-write.runtime.js')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    statedModuleSet: true,
    javaScriptSources: true,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
        export {};
        function allocate(lane) { return {lane, next:null}; }
        function transfer(pending, tail) {
          const saved = pending.next;
          pending.next = null;
          tail.next = saved;
        }
        const head = allocate(1), tail = allocate(2);
        head.next = head;
        transfer(head, tail);
        if (tail.next !== head || head.next !== null) throw new Error('lost saved link');`
      ]
    ])
  })
  assert.ok(result.source, JSON.stringify([...result.refusals, ...result.emissionRefusals]))
  const operations = (result.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap((block) => block.operations))
  const text = (operation: (typeof operations)[number]) => result.textOfNode(nodeOfOperation(operationOfResult(operation.lineage)))
  const read = operations.find((operation) => operation.kind === 'get' && text(operation) === 'pending.next')
  const save = operations.find((operation) => operation.kind === 'binding-write' && text(operation) === 'saved = pending.next')
  assert.ok(read?.kind === 'get' && save?.kind === 'binding-write')
  const carrier = read.result.representation
  // The nullable shared reference itself carries null. Check that the
  // save precedes the clear and the destination consumes the saved value.
  assert.ok(carrier.kind === 'native-record-ref' && carrier.ownership === 'shared-refcount')
  assert.match(
    result.source,
    /(b\d+) = \(gea_arg_0->next\);[\s\S]*gea_arg_0->next = [^;]*nullptr[^;]*;[\s\S]*gea_arg_1->next = std::move\(\1\);/
  )
  assert.deepEqual(save.value.representation, carrier)
})

test('restoring a module cell from a private snapshot does not add the local’s old scalar type', () => {
  const entry = resolve('test/runtime/js-field-seeded-null-holds-every-later-write.runtime.js')
  const run = (rebind: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: resolve('test/runtime/tsconfig.json'),
      statedModuleSet: true,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          let errors=null;
          function allocate() {
            const error=Error('last');
            if(errors===null) errors=[error]; else errors.push(error);
          }
          function process(flag,lanes){
            var snapshot=false;
            if(flag){
              snapshot=lanes;
              snapshot=errors;
              errors=null;
              ${rebind}
              errors=snapshot;
              snapshot=false;
            }
            return snapshot;
          }
          allocate(); process(true,4);
          console.log(errors?.length);`
        ]
      ])
    })
  const cell = (result: ReturnType<typeof run>) => {
    const initialized = [...result.graph.operations.values()].find(
      (operation) =>
        operation.family === 'binding' &&
        operation.action === 'initialize' &&
        result.textOfNode(nodeOfOperation(operation.id)) === 'errors=null'
    )
    assert.ok(initialized)
    assert.ok(
      [...result.graph.operations.values()].some((operation) => result.textOfNode(nodeOfOperation(operation.id)) === 'errors=snapshot')
    )
    return result.representations.plan.selected.get(initialized.results[0]!.id)
  }
  const saved = cell(run(''))
  assert.ok(saved?.kind === 'optional' && saved.absence === 'null' && saved.payload.kind === 'array-object')
  assert.equal(saved.payload.element.kind, 'native-record-ref')
  const rebound = cell(run('snapshot=true;'))
  assert.ok(rebound?.kind === 'optional' && rebound.payload.kind === 'tagged-union')
  assert.ok(rebound.payload.arms.some(({ value }) => value.kind === 'scalar' && value.domain === 'boolean'))
})

test('a Number loop keeps its physical lane storage from a completed compound assignment', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const build = (seed: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      statedModuleSet: true,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          let pinged = 0, interleaved = 1;
          const clz32 = Math.clz32;
          function entangle(root, pending) {
            0 !== (pending & 8) && (pending |= pending & 32);
            var allEntangled = root.mask;
            if (0 !== allEntangled)
              for (root = root.masks, allEntangled &= pending; 0 < allEntangled;) {
                var index = 31 - clz32(allEntangled);
                var bit = 1 << index;
                pending |= root[index];
                allEntangled &= ~bit;
              }
            return pending;
          }
          function mark(root, pending, attempt) {
            pending = entangle(root, pending);
            pending &= ~pinged;
            pending &= ~interleaved;
            if (attempt) root.done |= pending;
            attempt = root.masks;
            let result = 0;
            for (var lanes = ${seed}; 0 < lanes;) {
              const bit = 31 - clz32(lanes);
              result += bit;
              attempt[bit] = -1;
              lanes &= ~(1 << bit);
            }
            return result;
          }
          const input = {mask: 0, masks:[0,0,0,0], done:0};
          console.log(mark(input, 12, true), mark(input, null, false));`
        ]
      ])
    })
  const lanesReads = (result: ReturnType<typeof build>) =>
    [...result.graph.operations.values()]
      .filter(
        (operation) =>
          operation.family === 'binding' && operation.action === 'read' && result.textOfNode(nodeOfOperation(operation.id)) === 'lanes'
      )
      .map((operation) => result.representations.plan.selected.get(operation.results[0]!.id))
  const numbers = build('pending')
  const selected = lanesReads(numbers)
  assert.ok(selected.length > 1)
  assert.ok(selected.every((representation) => representation?.kind === 'scalar' && representation.domain === 'number'))
  assert.ok(numbers.source, JSON.stringify([...numbers.diagnostics.diagnostics, ...numbers.refusals, ...numbers.emissionRefusals]))
  const optional = lanesReads(build('root.done ? pending : void 0'))
  assert.ok(optional.some((representation) => representation?.kind !== 'scalar'))
})

const resolveLocal = (body: string, sourceCalls = false, sourceReturn = 'any', useCallSeeds = false) => {
  const entry = resolve('test/runtime/structural-local-value.ts')
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, strictNullChecks: true, noLib: true }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === resolve(entry)
      ? ts.createSourceFile(name, `declare function source(): ${sourceReturn}; declare function other(): any; ${body}`, version, true)
      : original(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)!
  const table = createStructuralTypeTable()
  const number = table.intern({ kind: 'primitive', primitive: 'number' })
  const string = table.intern({ kind: 'primitive', primitive: 'string' })
  const dynamic = table.intern({ kind: 'primitive', primitive: 'any' })
  const factAt = (node: ts.Node) =>
    ts.isCallExpression(node) && ts.isIdentifier(node.expression)
      ? node.expression.text === 'source'
        ? number
        : node.expression.text === 'other'
          ? string
          : dynamic
      : null
  const sourceCallReads: string[] = []
  const lookup = createLocalUnionResolver(
    checker,
    table,
    emptyParameterBindingCensus,
    indexValueFlow(checker, [file], wholeProgram),
    (node) => factAt(node) ?? (ts.isNumericLiteral(node) ? number : dynamic),
    sourceCalls ? () => null : factAt,
    sourceCalls
      ? (node) => {
          sourceCallReads.push(node.getText())
          return factAt(node)
        }
      : () => null,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    useCallSeeds ? isStructuralOwnCallableInvocationCandidate : undefined
  )
  const statement = file.statements.find(ts.isVariableStatement)!
  const declaration = statement.declarationList.declarations[0]!
  const read = (file.statements[file.statements.length - 1] as ts.ExpressionStatement).expression
  return { declared: lookup.typeAt(declaration), read: lookup.typeAt(read), table, sourceCallReads }
}

test('a complete native source refinement is shared by local declarations and reads', () => {
  const result = resolveLocal('let value = source(); value = source(); value;')
  assert.ok(result.declared)
  assert.equal(result.read, result.declared)
})

test('mixed and unresolved writes prevent partial source refinement', () => {
  for (const body of [
    'let value = source(); value = other(); value;',
    'let value = source(); value = JSON.parse("0"); value;',
    'let value = source(); value = 7; value;',
    'let value: any = source(); value;'
  ]) {
    const result = resolveLocal(body)
    assert.equal(result.declared, null, body)
    assert.equal(result.read, null, body)
  }
})

test('an authenticated executable call result joins every actual writer of an inferred local', () => {
  for (const body of [
    'const value = other(); value;',
    'let value = other(); value = 7; value;',
    'let value = other(); value = source(); value;',
    'let value; value = other(); value;'
  ]) {
    const result = resolveLocal(body, true)
    assert.ok(result.declared, body)
    assert.equal(result.read, result.declared, body)
    const shape = result.table.get(result.declared).shape
    assert.equal(shape.kind, 'union')
    if (shape.kind !== 'union') continue
    const members = shape.members.map((member) => result.table.get(member).shape)
    assert.ok(members.some((member) => member.kind === 'primitive' && member.primitive === 'string'))
    if (body.includes('value = 7') || body.includes('value = source'))
      assert.ok(members.some((member) => member.kind === 'primitive' && member.primitive === 'number'))
    if (body.includes('let value;')) assert.ok(members.some((member) => member.kind === 'primitive' && member.primitive === 'undefined'))
  }
})

test('source-call domains retain genuine dynamic writers and reject incomplete or annotated storage', () => {
  const dynamic = resolveLocal('let value = other(); value = JSON.parse("0"); value;', true)
  assert.ok(dynamic.declared)
  const shape = dynamic.table.get(dynamic.declared).shape
  assert.equal(shape.kind, 'union')
  if (shape.kind === 'union')
    assert.ok(
      shape.members.some((member) => {
        const field = dynamic.table.get(member).shape
        return field.kind === 'primitive' && field.primitive === 'any'
      })
    )
  for (const body of ['let value: any = other(); value;', 'let value = other(); value++; value;']) {
    const result = resolveLocal(body, true)
    assert.equal(result.declared, null, body)
    assert.equal(result.read, null, body)
  }
})

test('a different executable return prevents stale checker nullish narrowing', () => {
  const result = resolveLocal('const value = source(); value;', true, 'undefined')
  assert.ok(result.declared)
  assert.ok(result.read)
  assert.equal(result.read, result.declared)
  assert.notDeepEqual(result.table.get(result.read).shape, { kind: 'primitive', primitive: 'undefined' })
})

test('inferred aliases retain the complete source-call result domain', () => {
  const result = resolveLocal('let value = other(); const alias = value; alias;', true, 'any', true)
  assert.ok(result.declared)
  assert.equal(result.read, result.declared)
  assert.ok(result.sourceCallReads.includes('other()'))
})

test('a cyclic alias with no possible call seed does not resolve its writers for call refinement', () => {
  const body = 'let value; let left = 1; let right = left; left = right; value = left; value;'
  const ordinary = resolveLocal(body, true)
  const reduced = resolveLocal(body, true, 'any', true)
  assert.equal(ordinary.read, reduced.read)
  assert.ok(ordinary.sourceCallReads.includes('1'))
  assert.ok(!reduced.sourceCallReads.includes('1'))
})
