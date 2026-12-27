import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '../compiler.js'
import { noPluginCapabilities, type CompilerPlugin } from '../plugins/model.js'
import {
  nodeOfOperation,
  operationOfResult,
  type FunctionId,
  type OperationId,
  type PhysicalBodyId,
  type SemanticResultId,
  type StructuralTypeId
} from '../identity/ids.js'
import type { Representation } from '../representation/model.js'
import type { SemanticGraph } from '../semantics/model/graph.js'
import type { SemanticOperation } from '../semantics/model/operations.js'
import { pureEffects, throwingCompletion, type OperandSource } from '../semantics/model/operands.js'
import { reusedNumericLoopBindingSourceTransform } from '../semantics/reused-numeric-loop-binding-source-transform.js'
import { createIrBodyBuilder } from './build.js'
import type { SlotDrift } from './lower-operands.js'
import type { IrBody, TestOperation } from './model.js'
import { provenResultTruthiness, pruneProvenBranches } from './proven-branches.js'
import { verifyIrBody } from './verify.js'

const owner = 'proven-branch-owner' as FunctionId
const physical = 'proven-branch-body' as PhysicalBodyId
const absent = 'proven-absent-result' as SemanticResultId
const unrelated = 'unrelated-result' as SemanticResultId

test('a live module-cursor clone receives native values on fresh and replay paths', () => {
  const file = resolve('test/runtime/module-cursor-keeps-fresh-clone.runtime.js')
  const text = readFileSync(file, 'utf8')
  const normalized = reusedNumericLoopBindingSourceTransform({ fileName: file, text })
  assert.ok(normalized)
  const result = compile({
    rootFileNames: [file],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[file, normalized]]),
    includeIr: true
  })
  assert.ok(result.source, JSON.stringify([...result.refusals, ...result.emissionRefusals]))
  const update = result.irBodies?.find((body) => body.functionName === 'update')
  assert.ok(update)
  const operations = [...update.blocks.values()].flatMap((block) => block.operations)
  assert.ok(operations.some((operation) => operation.kind === 'allocate-record'))
  assert.deepEqual(
    operations.filter(
      (operation) =>
        operation.kind === 'convert' &&
        (operation.source.representation.kind === 'dynamic' || operation.result.representation.kind === 'dynamic') &&
        (operation.result.representation.kind !== 'dynamic' || operation.result.representation.reason !== 'thrown-error-carrier')
    ),
    []
  )
})

const type = 'proven-branch-type' as StructuralTypeId
const number: Representation = { kind: 'scalar', domain: 'number' }
const boolean: Representation = { kind: 'scalar', domain: 'boolean' }
const string: Representation = { kind: 'string' }
const dynamic: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
const base = (result: SemanticResultId) => ({
  id: result as string as OperationId,
  caller: { kind: 'function' as const, functionId: owner },
  operands: [],
  results: [{ id: result, role: 'value' as const, type }],
  completion: throwingCompletion,
  effects: pureEffects,
  evaluationOrdinal: 0
})
const absenceOperation: SemanticOperation = {
  ...base(absent),
  family: 'property',
  internalMethod: 'get',
  strict: true,
  keyIsComputed: false,
  descriptor: null,
  normalResult: 'undefined'
}
const graphOf = (...operations: SemanticOperation[]): Pick<SemanticGraph, 'operations'> => ({
  operations: new Map(operations.map((operation) => [operation.id, operation]))
})
const resultSource = (result: SemanticResultId): OperandSource => ({ kind: 'result', result })
const logical = (id: string, operator: string, left: OperandSource, right: OperandSource): SemanticOperation => ({
  ...base(id as SemanticResultId),
  family: 'computation',
  form: 'logical',
  operator,
  operands: [left, right].map((source, index) => ({
    source,
    role: index === 0 ? 'left' : 'right',
    ordinal: 0,
    type,
    evaluation: { kind: 'runtime' }
  }))
})

test('normal-result facts propagate through nested guards without assuming an unknown operand', () => {
  const inner = logical('inner', '&&', resultSource(unrelated), resultSource(absent))
  const outer = logical('outer', '&&', resultSource(unrelated), resultSource(inner.results[0]!.id))
  const unknown = logical('unknown', '||', resultSource(unrelated), resultSource(absent))
  const truth = logical('truth', '||', resultSource(absent), { kind: 'constant', literal: 'string', text: 'undefined' })
  // Deliberately reverse dependency order: facts must reach a fixed point.
  const facts = provenResultTruthiness(graphOf(outer, inner, unknown, truth, absenceOperation))
  assert.equal(facts.get(outer.results[0]!.id), false)
  assert.equal(facts.get(inner.results[0]!.id), false)
  assert.equal(facts.has(unknown.results[0]!.id), false)
  assert.equal(facts.get(truth.results[0]!.id), true)
})

test('a comma in a short-circuited loop preserves prefix effects and excludes its body', () => {
  const entry = resolve('test/fixtures/proven-comma-loop.ts')
  const source = `export {};
    function sample() { console.log('prefix marker'); return 0; }
    for (; (sample(), false) && Math.random() > 0;) {
      console.log('loop entry marker');
      break;
    }
    console.log('after loop marker');`
  const result = compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, source]]) })
  assert.ok(result.source, JSON.stringify([result.diagnostics.diagnostics, result.refusals]))
  assert.match(result.source, /prefix marker/)
  assert.doesNotMatch(result.source, /loop entry marker/)
  assert.match(result.source, /after loop marker/)
})

test('a never arm joins with null while a normal undefined arm keeps its own tag', () => {
  const entry = resolve('test/fixtures/never-null-conditional.ts')
  const source = `export {};
    function fail(): never { throw 1; }
    const flag = Date.now() > 1;
    console.log(flag ? fail() : null);
    console.log(flag ? undefined : null);`
  const result = compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, source]]), includeIr: true })
  assert.ok(result.source, JSON.stringify([result.diagnostics.diagnostics, result.refusals]))
  const operations = result.irBodies?.flatMap((body) => [...body.blocks.values()].flatMap((block) => block.operations)) ?? []
  const phis = operations.filter((operation) => operation.kind === 'phi')
  assert.ok(phis.some(({ result }) => result.representation.kind === 'null'))
  assert.ok(
    phis.some(({ result }) => {
      const { representation } = result
      return (
        representation.kind === 'tagged-union' &&
        representation.arms.some(({ value }) => value.kind === 'undefined') &&
        representation.arms.some(({ value }) => value.kind === 'null')
      )
    })
  )
})

const objectNegation = (ordinal = 0, proof = true): SemanticOperation => ({
  ...base('object-negation' as SemanticResultId),
  family: 'computation',
  form: 'unary',
  operator: '!',
  ...(proof ? { operandObjectTruthy: true as const } : {}),
  operands: [{ source: { kind: 'parameter', ordinal }, role: 'operand', ordinal: 0, type, evaluation: { kind: 'runtime' } }]
})

test('a source object negation prunes only its exact entered operand and retains evaluation', () => {
  const builder = createIrBodyBuilder(physical, owner, null)
  const entry = builder.openBlock(),
    taken = builder.openBlock(),
    skipped = builder.openBlock()
  const record: Representation = { kind: 'record', shapeId: type, fields: [], accessors: [], ownership: 'shared-refcount' }
  const value = builder.parameter(entry, unrelated, 0, record)
  const negated = builder.compute(entry, 'object-negation' as SemanticResultId, 'unary', '!', [{ value, representation: record }], boolean)
  const condition = builder.test(entry, 'object-negation' as SemanticResultId, { value: negated, representation: boolean }, 'to-boolean')
  builder.branch(entry, 'object-negation' as SemanticResultId, { value: condition, representation: boolean }, taken, skipped)
  builder.return(taken, null, null)
  builder.return(skipped, null, null)
  const body = builder.seal(),
    bodies = new Map([[physical, body]])
  const result = pruneProvenBranches(bodies, graphOf(objectNegation())).bodies.get(physical)!
  assert.equal(result.blocks.has(taken), false)
  assert.deepEqual(result.blocks.get(entry)!.operations, body.blocks.get(entry)!.operations)
  assert.equal(result.blocks.get(entry)!.terminator.kind, 'jump')
  for (const semantic of [objectNegation(1), objectNegation(0, false), { ...objectNegation(), operator: '~' }])
    assert.equal(pruneProvenBranches(bodies, graphOf(semantic)).bodies, bodies)
})

test('an abrupt Get removes normal successors before an unrelated nested handler', () => {
  const run = (where: 'entry' | 'try' | 'finally') => {
    const builder = createIrBodyBuilder(physical, owner, null)
    const entry = builder.openBlock()
    const tryEntry = builder.openBlock()
    const catchEntry = builder.openBlock()
    const finallyEntry = builder.openBlock()
    const finallyExit = builder.openBlock()
    const join = builder.openBlock()
    const checked = where === 'entry' ? entry : where === 'try' ? tryEntry : finallyEntry
    const receiver = builder.constant(checked, unrelated, 'undefined', 'undefined', { kind: 'undefined' })
    const key = builder.constant(checked, unrelated, 'length', 'string', string)
    builder.get(checked, absent, { value: receiver, representation: { kind: 'undefined' } }, { value: key, representation: string }, number)
    builder.jump(entry, null, tryEntry)
    builder.jump(tryEntry, null, join)
    builder.jump(catchEntry, null, join)
    builder.jump(finallyEntry, null, finallyExit)
    builder.return(finallyExit, null, null)
    builder.return(join, null, null)
    const region = 'nested-exception-region' as OperationId
    const body = builder.seal([{ region, tryEntry, catchEntry, finallyEntry, finallyExit, join, externalTransferTargets: [entry] }])
    return { body, entry, checked, tryEntry }
  }
  const outer = run('entry')
  const pruned = pruneProvenBranches(new Map([[physical, outer.body]]), graphOf(absenceOperation)).bodies.get(physical)!
  assert.equal(pruned.blocks.has(outer.tryEntry), false)
  assert.deepEqual(pruned.tryRegions, [])
  const block = pruned.blocks.get(outer.entry)!
  assert.equal(block.terminator.kind, 'throw')
  assert.deepEqual(
    block.operations.map((operation) => operation.kind),
    ['constant', 'constant', 'compute']
  )
  const check = block.operations[2]
  assert.ok(check?.kind === 'compute' && check.form === 'require-object-coercible')
  for (const where of ['try', 'finally'] as const) {
    const protectedBody = run(where)
    const bodies = new Map([[physical, protectedBody.body]])
    assert.equal(pruneProvenBranches(bodies, graphOf(absenceOperation)).bodies, bodies)
    assert.equal(protectedBody.body.blocks.get(protectedBody.checked)?.operations.at(-1)?.kind, 'get')
  }
})

test('a sealed nullish loop-head Get throws after reading a reused native local', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const run = (queue: string) =>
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
          function check(node) {
            var tag = node.tag;
            if ((tag === 0 || tag === 11) && node.flags & 8 && ((tag = node.queue), null !== tag && ((tag = tag.stores), null !== tag))) {
              for (let i = 0; i < tag.length; ++i) {
                const row = tag[i];
                try { console.log(row.getSnapshot()); } catch (error) { return false; }
              }
            }
            return true;
          }
          console.log(check({tag: 0, flags: 8, queue: ${queue}}));`
        ]
      ])
    })
  const absent = run('{ baseState: 4 }')
  const head = [...absent.graph.operations.values()].find((operation) => absent.textOfNode(nodeOfOperation(operation.id)) === 'tag.length')
  assert.ok(head?.family === 'property' && head.abruptGetReceiver === 'undefined')
  const body = absent.irBodies?.find((body) => body.functionName === 'check')
  assert.ok(body)
  const operations = [...body.blocks.values()].flatMap((block) => block.operations)
  const text = (operation: (typeof operations)[number]) => absent.textOfNode(nodeOfOperation(operationOfResult(operation.lineage)))
  assert.ok(
    operations.some(
      (operation) => operation.kind === 'compute' && operation.form === 'require-object-coercible' && text(operation) === 'tag.length'
    )
  )
  assert.ok(!operations.some((operation) => operation.kind === 'get' && text(operation) === 'tag[i]'))
  const present = run('{ stores: [{ getSnapshot() { return 1; } }] }')
  assert.ok(
    ![...present.graph.operations.values()].some(
      (operation) => operation.family === 'property' && operation.abruptGetReceiver !== undefined
    )
  )
})

test('closed object-only constructor options do not demand a conversion from an unreachable fallback', () => {
  const result = compile({
    rootFileNames: [resolve('test/runtime/arithmetic-over-two-dynamic-operands.runtime.js')],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    closedScriptScope: true,
    includeIr: true
  })
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.notEqual(result.certificate, null, JSON.stringify(result.refusals))
  assert.notEqual(result.source, null, JSON.stringify(result.emissionRefusals))
  const proof = [...result.graph.operations.values()].find(
    (operation) => operation.family === 'computation' && operation.operandObjectTruthy === true
  )
  assert.ok(proof)
  assert.ok(proof.results[0])
  assert.equal(provenResultTruthiness(result.graph).get(proof.results[0].id), false)
  // The pruning pass retains condition evaluation. Once the branch is gone,
  // ordinary dead-value elimination may remove this pure negation itself.
  assert.ok(
    !(result.irBodies ?? []).some((body) =>
      [...body.blocks.values()].some((block) =>
        block.operations.some(
          (operation) =>
            operation.kind === 'convert' &&
            operation.source.representation.kind === 'record' &&
            operation.source.representation.fields.length === 0 &&
            operation.result.representation.kind === 'record' &&
            operation.result.representation.ownership === 'owned' &&
            operation.result.representation.fields.length > 0
        )
      )
    )
  )
  assert.ok(!result.refusals.some((row) => row.key.includes('shared-refcount,;)->record(')))
})

const guardedBody = (
  predicate: TestOperation['predicate'] = 'to-boolean',
  receiverRepresentation: Representation = number,
  readRepresentation: Representation = dynamic
) => {
  const builder = createIrBodyBuilder(physical, owner, null)
  const entry = builder.openBlock()
  const taken = builder.openBlock()
  const skipped = builder.openBlock()
  const join = builder.openBlock()
  const receiver = builder.constant(entry, unrelated, '1', 'number', receiverRepresentation)
  const key = builder.constant(entry, unrelated, 'marker', 'string', string)
  const read = builder.get(
    entry,
    absent,
    { value: receiver, representation: receiverRepresentation },
    { value: key, representation: string },
    readRepresentation
  )
  const condition = builder.test(entry, absent, { value: read, representation: readRepresentation }, predicate)
  builder.branch(entry, absent, { value: condition, representation: boolean }, taken, skipped)
  const yes = builder.constant(taken, unrelated, '1', 'number', number)
  builder.jump(taken, null, join)
  const no = builder.constant(skipped, unrelated, '0', 'number', number)
  builder.jump(skipped, null, join)
  const merged = builder.phi(
    join,
    unrelated,
    [
      { block: taken, value: { value: yes, representation: number } },
      { block: skipped, value: { value: no, representation: number } }
    ],
    number
  )
  builder.return(join, null, { value: merged, representation: number })
  return { body: builder.seal(), entry, taken, skipped, join, yes, read }
}

test('pruning preserves condition evaluation, removes unreachable definitions, and repairs merge predecessors', () => {
  const { body, entry, taken, skipped, join, yes, read } = guardedBody()
  const pruned = pruneProvenBranches(new Map([[physical, body]]), graphOf(absenceOperation)).bodies.get(physical)!
  assert.deepEqual(pruned.blocks.get(entry)!.operations, body.blocks.get(entry)!.operations)
  assert.deepEqual(pruned.blocks.get(entry)!.terminator, { kind: 'jump', lineage: absent, target: skipped })
  assert.equal(pruned.blocks.has(taken), false)
  assert.equal(pruned.values.has(yes), false)
  assert.equal(pruned.values.has(read), true, 'the read can still throw and must execute')
  const phi = pruned.blocks.get(join)!.operations[0]!
  assert.equal(phi.kind, 'phi')
  if (phi.kind === 'phi')
    assert.deepEqual(
      phi.incoming.map((edge) => edge.block),
      [skipped]
    )
  assert.deepEqual(verifyIrBody(pruned), [])
})

test('a shared lineage does not turn a presence test into a truthiness test', () => {
  for (const predicate of ['is-present', 'is-defined'] as const) {
    const { body } = guardedBody(predicate)
    const bodies = new Map([[physical, body]])
    assert.equal(pruneProvenBranches(bodies, graphOf(absenceOperation)).bodies, bodies)
  }
})

test('missing proof and generator control flow keep the original body', () => {
  const { body } = guardedBody()
  const bodies = new Map([[physical, body]])
  assert.equal(pruneProvenBranches(bodies, graphOf()).bodies, bodies)
  const generatorBodies = new Map([[physical, { ...body, generator: true }]])
  assert.equal(pruneProvenBranches(generatorBodies, graphOf(absenceOperation)).bodies, generatorBodies)
})

test('a proven conditional removes the impossible input while retaining catch and finally', () => {
  const entry = resolve('test/fixtures/proven-branches.js')
  const source = `// @ts-nocheck
    export {};
    const cell = { current: null };
    let events = '';
    function run() {
      try {
        const prior = cell.current;
        throw (null !== prior ? prior.types : null);
      } catch {
        events += 'caught';
      } finally {
        events += 'cleaned';
      }
    }
    run();
    if (events !== 'caughtcleaned') throw new Error(events);`
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals, ...result.emissionRefusals]))
  assert.match(result.source, /catch \(\.\.\.\)/)
  assert.match(result.source, /"caught"/)
  assert.match(result.source, /"cleaned"/)
})

test('strict comparisons retain a native reference undefined lane while disjoint primitive branches still prune', () => {
  const reference: Representation = {
    kind: 'class-ref',
    declaration: 'strict-receiver' as never,
    shapeId: 'strict-receiver-shape' as never,
    ownership: 'shared-refcount',
    ancestors: []
  }
  for (const representation of [reference, number]) {
    const builder = createIrBodyBuilder(physical, owner, null)
    const entry = builder.openBlock()
    const taken = builder.openBlock()
    const skipped = builder.openBlock()
    const receiver = builder.receiver(entry, unrelated, representation)
    const missing: Representation = { kind: 'undefined' }
    const undefinedValue = builder.constant(entry, absent, 'undefined', 'undefined', missing)
    const condition = builder.compute(
      entry,
      unrelated,
      'equality',
      '===',
      [
        { value: receiver, representation },
        { value: undefinedValue, representation: missing }
      ],
      boolean
    )
    builder.branch(entry, unrelated, { value: condition, representation: boolean }, taken, skipped)
    builder.return(taken, null, null)
    builder.return(skipped, null, null)
    const body = builder.seal()
    const pruned = pruneProvenBranches(new Map([[physical, body]]), graphOf()).bodies.get(physical)!
    assert.equal(pruned.blocks.get(entry)!.terminator.kind, representation === reference ? 'branch' : 'jump')
    assert.equal(pruned.blocks.has(taken), representation === reference)
    assert.deepEqual(verifyIrBody(pruned), [])
  }
})

test('loose nullish inequality prunes uses of an exact undefined result', () => {
  const builder = createIrBodyBuilder(physical, owner, null)
  const entry = builder.openBlock()
  const taken = builder.openBlock()
  const skipped = builder.openBlock()
  const missing: Representation = { kind: 'undefined' }
  const nil: Representation = { kind: 'null' }
  const undefinedValue = builder.constant(entry, absent, 'undefined', 'undefined', missing)
  const nullValue = builder.constant(entry, unrelated, 'null', 'null', nil)
  const condition = builder.compute(
    entry,
    unrelated,
    'equality',
    '!=',
    [
      { value: nullValue, representation: nil },
      { value: undefinedValue, representation: missing }
    ],
    boolean
  )
  builder.branch(entry, unrelated, { value: condition, representation: boolean }, taken, skipped)
  builder.return(taken, null, null)
  builder.return(skipped, null, null)
  const body = builder.seal()
  const pruned = pruneProvenBranches(new Map([[physical, body]]), graphOf()).bodies.get(physical)!
  assert.equal(pruned.blocks.get(entry)!.terminator.kind, 'jump')
  assert.equal(pruned.blocks.has(taken), false)
  assert.ok(pruned.blocks.has(skipped))
  assert.deepEqual(verifyIrBody(pruned), [])
})

test('conversion refusals disappear only with the block that would execute them', () => {
  const { body, entry, taken } = guardedBody()
  const drift = (block: typeof entry): SlotDrift => ({
    block,
    operation: absenceOperation.id,
    role: 'value',
    ordinal: 0,
    source: 'string',
    slot: 'number',
    reason: 'no conversion',
    sourceRepresentation: string,
    slotRepresentation: number
  })
  const dead = drift(taken)
  const live = drift(entry)
  const unrelatedBody = drift('another-body-block' as typeof entry)
  const rows = [dead, live, unrelatedBody]
  const bodies = new Map([[physical, body]])
  assert.deepEqual(pruneProvenBranches(bodies, graphOf(absenceOperation), rows).slotDrift, [live, unrelatedBody])
  assert.equal(pruneProvenBranches(bodies, graphOf(), rows).slotDrift, rows)
})

test('a materialized absent Get still removes the impossible continuation after a call', () => {
  const missing: Representation = { kind: 'undefined' }
  const call = 'missing-method-call' as SemanticResultId
  for (const calleeLineage of [absent, unrelated]) {
    const builder = createIrBodyBuilder(physical, owner, null)
    const entry = builder.openBlock()
    const continuation = builder.openBlock()
    const evaluated = builder.parameter(entry, unrelated, 0, number)
    const callee = builder.constant(entry, calleeLineage, 'undefined', 'undefined', missing)
    builder.call(entry, call, { value: callee, representation: missing }, null, [{ value: evaluated, representation: number }], null)
    builder.constant(entry, unrelated, 'later', 'string', string)
    builder.jump(entry, null, continuation)
    builder.return(continuation, null, null)
    const body = builder.seal()
    const bodies = new Map([[physical, body]])
    const result: IrBody = pruneProvenBranches(bodies, graphOf(absenceOperation)).bodies.get(physical)!
    if (calleeLineage === unrelated) assert.equal(result, body)
    else {
      assert.deepEqual(result.blocks.get(entry)!.operations, body.blocks.get(entry)!.operations.slice(0, 3))
      assert.equal(result.blocks.get(entry)!.terminator.kind, 'throw')
      assert.equal(result.blocks.has(continuation), false)
      assert.deepEqual(verifyIrBody(result), [])
    }
  }
})

test('a known undefined read keeps a native nullish check when receiver presence is not established', () => {
  const missing: Representation = { kind: 'undefined' }
  for (const receiver of [number, { kind: 'optional', payload: number, absence: 'undefined' }] as const) {
    const { body, entry, read } = guardedBody('to-boolean', receiver, missing)
    const pruned: IrBody = pruneProvenBranches(new Map([[physical, body]]), graphOf(absenceOperation)).bodies.get(physical)!
    const operations = pruned.blocks.get(entry)!.operations
    assert.equal(operations.find((operation) => 'result' in operation && operation.result?.id === read)?.kind, 'constant')
    const checks = operations.filter((operation) => operation.kind === 'compute' && operation.form === 'require-object-coercible')
    assert.equal(checks.length, receiver.kind === 'optional' ? 1 : 0)
    assert.deepEqual(operations.slice(0, 2), body.blocks.get(entry)!.operations.slice(0, 2), 'base and key still evaluate')
    assert.deepEqual(verifyIrBody(pruned), [])
  }
})

test('a read on a receiver that can only be nullish throws there, and nothing after it in the block survives', () => {
  for (const kind of ['undefined', 'null'] as const) {
    const receiver: Representation = { kind }
    const { body, entry } = guardedBody('to-boolean', receiver, dynamic)
    const pruned: IrBody = pruneProvenBranches(new Map([[physical, body]]), graphOf()).bodies.get(physical)!
    const block = pruned.blocks.get(entry)!
    const last = block.operations.at(-1)
    assert.equal(last?.kind === 'compute' && last.form, 'require-object-coercible')
    assert.equal(
      block.operations.some((operation) => operation.kind === 'get' || operation.kind === 'test'),
      false
    )
    assert.equal(block.terminator.kind, 'throw')
    assert.deepEqual(block.operations.slice(0, 2), body.blocks.get(entry)!.operations.slice(0, 2), 'base and key still evaluate')
    assert.equal(pruned.blocks.size, 1, 'every successor is unreachable')
    assert.deepEqual(verifyIrBody(pruned), [])
  }
  const { body } = guardedBody('to-boolean', { kind: 'optional', payload: number, absence: 'undefined' }, dynamic)
  assert.equal(
    pruneProvenBranches(new Map([[physical, body]]), graphOf()).bodies.get(physical),
    body,
    'a maybe-present receiver keeps its read'
  )
})

const undefinedType = 'proven-undefined-type' as StructuralTypeId
const stringType = 'proven-string-type' as StructuralTypeId
const typedGraphOf = (...operations: SemanticOperation[]): Pick<SemanticGraph, 'operations' | 'structuralTypes'> => ({
  operations: new Map(operations.map((operation) => [operation.id, operation])),
  structuralTypes: new Map([
    [undefinedType, { shape: { kind: 'primitive', primitive: 'undefined' } }],
    [stringType, { shape: { kind: 'primitive', primitive: 'string' } }]
  ]) as unknown as SemanticGraph['structuralTypes']
})
const typeofOf = (id: string, operandType: StructuralTypeId): SemanticOperation => ({
  ...base(id as SemanticResultId),
  family: 'computation',
  form: 'typeof',
  operator: 'typeof',
  operands: [
    {
      source: { kind: 'constant', literal: 'undefined', text: 'undefined' },
      role: 'operand',
      ordinal: 0,
      type: operandType,
      evaluation: { kind: 'runtime' }
    }
  ]
})
const typeofEquality = (id: string, operator: string, typeofResult: string): SemanticOperation => ({
  ...base(id as SemanticResultId),
  family: 'computation',
  form: 'equality',
  operator,
  operands: [
    { source: resultSource(typeofResult as SemanticResultId), role: 'left', ordinal: 0, type: stringType, evaluation: { kind: 'runtime' } },
    {
      source: { kind: 'constant', literal: 'string', text: 'undefined' },
      role: 'right',
      ordinal: 1,
      type: stringType,
      evaluation: { kind: 'runtime' }
    }
  ]
})

test('typeof of a value whose sealed type is undefined decides its comparison with a string, and the guard that holds it', () => {
  // `typeof HTMLCanvasElement !== 'undefined' && image instanceof HTMLCanvasElement`
  // on a host that declares the global absent: the read is `undefined`.
  const present = typeofOf('typeof-absent', undefinedType)
  const guard = typeofEquality('guard', '!==', 'typeof-absent')
  const early = typeofEquality('early-return', '===', 'typeof-absent')
  const conjunction = logical('conjunction', '&&', resultSource('guard' as SemanticResultId), resultSource(unrelated))
  const facts = provenResultTruthiness(typedGraphOf(conjunction, guard, early, present))
  assert.equal(facts.get('guard' as SemanticResultId), false)
  assert.equal(facts.get('early-return' as SemanticResultId), true)
  assert.equal(facts.get('conjunction' as SemanticResultId), false)
})

test('typeof of a value that may be defined decides nothing', () => {
  const live = typeofOf('typeof-live', stringType)
  const guard = typeofEquality('guard', '!==', 'typeof-live')
  const facts = provenResultTruthiness(typedGraphOf(guard, live))
  assert.equal(facts.has('guard' as SemanticResultId), false)
})

test('a decided typeof equality prunes the branch it guards, keeping the comparison evaluated', () => {
  const guardResult = 'guard-result' as SemanticResultId
  const builder = createIrBodyBuilder(physical, owner, null)
  const entry = builder.openBlock()
  const taken = builder.openBlock()
  const skipped = builder.openBlock()
  const name = builder.constant(entry, guardResult, 'undefined', 'string', string)
  const other = builder.constant(entry, guardResult, 'undefined', 'string', string)
  const condition = builder.compute(
    entry,
    guardResult,
    'equality',
    '!==',
    [
      { value: name, representation: string },
      { value: other, representation: string }
    ],
    boolean
  )
  builder.branch(entry, guardResult, { value: condition, representation: boolean }, taken, skipped)
  builder.return(taken, null, { value: name, representation: string })
  builder.return(skipped, null, { value: other, representation: string })
  const body = builder.seal()
  const facts = typedGraphOf(typeofEquality('guard-result', '!==', 'typeof-absent'), typeofOf('typeof-absent', undefinedType))
  const pruned = pruneProvenBranches(new Map([[physical, body]]), facts).bodies.get(physical)!
  assert.deepEqual(pruned.blocks.get(entry)!.terminator, { kind: 'jump', lineage: guardResult, target: skipped })
  assert.equal(pruned.blocks.has(taken), false)
  assert.ok(
    pruned.blocks.get(entry)!.operations.some((operation) => operation.kind === 'compute'),
    'the comparison still executes'
  )
  assert.deepEqual(verifyIrBody(pruned), [])
})

test('a typeof guard of a host constant whose carrier has no settled present answer stays a runtime question', () => {
  const entry = resolve('test/fixtures/global-this-host-builtin.ts')
  const provider: CompilerPlugin = {
    name: 'constant-provider',
    instantiate: () => ({
      producers: () => [],
      lower: () => false,
      capabilities: { ...noPluginCapabilities, nativeConstants: new Map([['hostToken', 'gea::Value::undefined()']]) }
    })
  }
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    plugins: [provider],
    sourceOverlay: new Map([
      [entry, "export {}; declare const hostToken: any; console.log(typeof hostToken !== 'undefined' ? 'present' : 'absent');"]
    ])
  })
  assert.deepEqual(result.refusals, [])
  assert.ok(result.source !== null)
  assert.match(result.source, /typeOfTag\(\(gea::Value::undefined\(\)\)\)/)
  assert.match(result.source, /"absent"/)
})
