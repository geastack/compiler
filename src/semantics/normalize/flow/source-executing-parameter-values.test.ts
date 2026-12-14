import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { indexValueFlow } from './value-flow.js'
import { wholeProgram } from '../reachability.js'
import { attachDeferredIntrinsicProtocolLedger, createDeferredIntrinsicProtocolLedger } from '../deferred-intrinsic-protocols.js'
import { directParameterArgumentUpperBoundOf, sourceExecutingParameterValuesOf } from './source-executing-parameter-values.js'
import { sourceBindingValuesOf, valueLeavesOf } from './value-provenance.js'
import { createCensusComputedKeysOf } from '../host-mutation-computed-keys.js'
import { closedCallableAuthorityOf } from './callable-reach.js'

const inspect = (source: string) => {
  const entry = resolve('test/fixtures/source-executing-parameter-values.ts')
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, types: [] }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === entry ? ts.createSourceFile(name, `export {};\n${source}`, version, true) : original(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)!
  const flow = indexValueFlow(checker, [file], wholeProgram)
  const ledger = createDeferredIntrinsicProtocolLedger()
  attachDeferredIntrinsicProtocolLedger(flow, ledger)
  const named = file.statements.find((one): one is ts.FunctionDeclaration => ts.isFunctionDeclaration(one) && one.name?.text === 'sink')
  const callbackCall = file.statements.find(
    (one): one is ts.ExpressionStatement =>
      ts.isExpressionStatement(one) &&
      ts.isCallExpression(one.expression) &&
      ((ts.isPropertyAccessExpression(one.expression.expression) && one.expression.expression.name.text === 'forEach') ||
        (ts.isIdentifier(one.expression.expression) && one.expression.expression.text === 'forward'))
  )
  const callback = callbackCall && (callbackCall.expression as ts.CallExpression).arguments.find(ts.isFunctionExpression)
  const binding = file.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((statement) => ts.isIdentifier(statement.name) && statement.name.text === 'sink')
  const fallback = binding?.initializer && ts.isConditionalExpression(binding.initializer) ? binding.initializer.whenFalse : undefined
  const body =
    named ??
    (callback && ts.isFunctionExpression(callback) ? callback : undefined) ??
    (fallback && ts.isFunctionExpression(fallback) ? fallback : undefined)
  assert.ok(body)
  const parameter = body.parameters[0]!
  const expression = (body.body!.statements[0] as ts.ReturnStatement).expression!
  const defaultUse = () => {
    const statement = body.body!.statements.find(ts.isSwitchStatement)!
    const arm = statement.caseBlock.clauses.find(ts.isDefaultClause)!
    return (arm.statements[0] as ts.ReturnStatement).expression!
  }
  return {
    directUpperBound: () => directParameterArgumentUpperBoundOf(checker, flow, parameter)?.map((actual) => actual.getText()) ?? null,
    raw: () => ledger.capture(() => sourceExecutingParameterValuesOf(checker, flow, parameter)).value,
    atDefault: () => ledger.capture(() => sourceExecutingParameterValuesOf(checker, flow, parameter, defaultUse())).value,
    enumeratedProps: () => {
      const test = body.body!.statements.find(ts.isIfStatement)!
      const loop = test.thenStatement as ts.ForInStatement
      return ledger.capture(() => sourceExecutingParameterValuesOf(checker, flow, parameter, loop.expression))
    },
    keysAtDefault: () =>
      createCensusComputedKeysOf(
        checker,
        flow,
        closedCallableAuthorityOf(
          checker,
          flow,
          (value) => checker.getTypeAtLocation(value),
          () => undefined
        )
      )(defaultUse())?.keys,
    leaves: () =>
      ledger.capture(() =>
        valueLeavesOf(flow, expression, {
          parameterValuesOf: (one) => sourceExecutingParameterValuesOf(checker, flow, one),
          bindingValuesOf: (one) => sourceBindingValuesOf(checker, flow, one)
        })
      ).value
  }
}

test('direct calls to a private conditional binding supply the fallback function arguments', () => {
  const source = `
    declare const flag: boolean
    declare function external(value: unknown): unknown
    const sink = flag ? external : function (value) { return value }
    sink('first')
    sink('second')
  `
  assert.deepEqual(
    inspect(source)
      .raw()
      ?.map((value) => value.getText()),
    ["'first'", "'second'"]
  )
  assert.equal(inspect(`${source}\nexternal(sink)`).raw(), null)
})

test('direct recursive forwarding enumerates callback arguments without following unrelated values', () => {
  const source = (extra: string) => `
    function forward(callback: (value: string) => unknown) {
      if (retry()) return forward(callback);
      ${extra}
      return (callback = callback('entered'), enabled() && (callback = transform(callback)), observe(callback));
    }
    forward(function (value) { return value; });
  `
  assert.deepEqual(
    inspect(source(''))
      .raw()
      ?.map((value) => value.getText()),
    ["'entered'"]
  )
  assert.equal(inspect(source('observe(callback);')).raw(), null)
})

test('a closed stock Map callback receives the stored values', () => {
  const checked = inspect(`
    const values = new Map<number, string>();
    values.set(1, 'first');
    values.set(2, 'second');
    values.forEach(function (value) { return value; });
  `)
  assert.deepEqual(
    checked.raw()?.map((value) => value.getText()),
    ["'first'", "'second'"]
  )
})

test('a closed literal dispatch excludes only callers that cannot enter the default arm', () => {
  const checked = inspect(`function sink(value, tag) {
    switch (tag) {
      case 'terminated': return 0
      case 'fallthrough': value.toString()
      default: return value
      case 'later': return 1
    }
  }
  sink(1, 'terminated'); sink(2, 'fallthrough'); sink(3, 'later');
  sink(4, 'unknown'); sink(5, String('terminated'))`)
  assert.deepEqual(
    checked.atDefault()?.map((one) => one.getText()),
    ['2', '4', '5']
  )
})

test('the mutation key census excludes arguments on calls that cannot reach the computed read', () => {
  const checked = inspect(`
    function sink(value, tag) { switch (tag) {
      case 'other': return ''
      default: return value
    } }
    sink('__reactResources$collision', 'other')
    sink('checked', 'input')
    sink('value', 'input')
  `)
  assert.deepEqual(checked.keysAtDefault(), new Set(['checked', 'value']))
})

test('the default arm reads the entry parameter when sibling reassignments cannot reach it', () => {
  const source = (before: string) => `
    function sink(key) {
      switch (key) {
        ${before}
        default: return key
      }
    }
    sink('markup')
    sink('id')
  `
  const sameInput = inspect(source("case 'markup': key = unknown(); break;"))
  assert.equal(sameInput.raw(), null)
  assert.deepEqual(sameInput.keysAtDefault(), new Set(['id']))
  assert.equal(inspect(source("case 'markup': key = unknown();")).atDefault(), null)
  assert.equal(inspect(source('case (key = unknown()): break;')).atDefault(), null)
})

test('a guarded enumeration sees only callers that can reach its predicate branch', () => {
  const checked = inspect(`
    function custom(tag: string) {
      if (-1 === tag.indexOf('-')) return false
      return true
    }
    function sink(value, tag) {
      if (custom(tag)) for (const key in value) return key
    }
    sink({ foreign: true }, 'link')
    sink({ throwing: true }, 42)
    sink({ missingMethod: true }, {})
    sink({ selected: true }, 'custom-style')
    sink({ customMethod: true }, { indexOf() { return 0 } })
  `)
  assert.equal(checked.raw()?.length, 5)
  const proof = checked.enumeratedProps()
  assert.deepEqual(
    proof.value?.map((value) => value.getText()),
    ['{ selected: true }', '{ customMethod: true }']
  )
  assert.ok(proof.requirements.some((receipt) => receipt.intrinsic === 'String'))
  assert.ok(proof.requirements.some((receipt) => receipt.intrinsic === 'Number' && receipt.prototypeAbsentNames?.includes('indexOf')))
  assert.ok(proof.requirements.some((receipt) => receipt.intrinsic === 'Object' && receipt.prototypeAbsentNames?.includes('indexOf')))
})

test('direct literal guards rule out opaque receiver arguments before expanding their frames', () => {
  const source = (calls: string, beforeGuard = '') => `
    declare function opaque(): object;
    function custom(tag: string) {
      if (-1 === tag.indexOf('-')) return false
      return true
    }
    function sink(value, tag) {
      ${beforeGuard}
      if (custom(tag)) for (const key in value) return key
    }
    function forward() { sink(opaque(), 'button'); }
    forward();
    ${calls}
  `
  const proof = inspect(source("sink(opaque(), 'input');")).enumeratedProps()
  assert.deepEqual(proof.value, [])
  assert.ok(proof.requirements.some((receipt) => receipt.intrinsic === 'String'))
  const withActive = inspect(source("sink({ open: true }, 'custom-button');")).enumeratedProps()
  assert.deepEqual(
    withActive.value?.map((value) => value.getText()),
    ['{ open: true }']
  )
  const rebound = inspect(source('', "tag = 'custom-button';")).enumeratedProps()
  assert.notDeepEqual(rebound.value, [])
  for (const candidate of [
    source('sink({}, undefined);').replace('sink(value, tag)', "sink(value, tag = 'custom-button')"),
    source("sink(...[{}, 'custom-button'] as const);"),
    source("sink({}, 'custom-button', 1);").replace('sink(value, tag)', 'sink(value, tag, ...extra)'),
    source("sink.bind(undefined, {}, 'custom-button')();")
  ]) {
    assert.notDeepEqual(inspect(candidate).enumeratedProps().value, [])
  }
})

test('an unentered use has no argument values even when the parameter is rebound', () => {
  const check = (tag: string) =>
    inspect(`
      declare function external(): object
      function custom(tag: string) {
        if (-1 === tag.indexOf('-')) return false
        return true
      }
      function sink(value, tag) {
        value = external()
        if (custom(tag)) for (const key in value) return key
      }
      sink({}, ${JSON.stringify(tag)})
    `).enumeratedProps()
  const excluded = check('button')
  assert.deepEqual(excluded.value, [])
  assert.ok(excluded.requirements.some((receipt) => receipt.intrinsic === 'String'))
  assert.equal(check('custom-button').value, null)
})

test('a repeated switch label or rewritten selector retains the incoming value', () => {
  for (const source of [
    `function sink(value, tag) {
      switch (tag) {
        case 'same': value.toString()
        default: return value
        case 'same': return 0
      }
    }
    sink(1, 'same')`,
    `function sink(value, tag) {
      tag = 'other'
      switch (tag) {
        case 'same': return 0
        default: return value
      }
    }
    sink(1, 'same')`
  ]) {
    assert.deepEqual(
      inspect(source)
        .atDefault()
        ?.map((one) => one.getText()),
      ['1']
    )
  }
})

test('only a completely unentered wrapper is absent from actual parameter inputs', () => {
  const source = `function sink(value) { return value }
    function unused() { sink('unentered') }
    sink(1)`
  assert.deepEqual(
    inspect(source)
      .leaves()
      ?.map((one) => one.getText()),
    ['1']
  )
  assert.deepEqual(
    new Set(
      inspect(source + '; unused()')
        .leaves()
        ?.map((one) => one.getText())
    ),
    new Set(['1', "'unentered'"])
  )
})

test('ordinary caller absence does not exclude calls made from a constructor', () => {
  const checked = inspect(`
    function sink(value) { return value }
    class Holder {
      constructor() { sink('constructor') }
    }
    new Holder()
    sink('module')
  `)
  assert.deepEqual(new Set(checked.leaves()?.map((one) => one.getText())), new Set(["'constructor'", "'module'"]))
})

test('repeated executing forwarding callers retain every actual argument', () => {
  const checked = inspect(`function sink(value) { return value }
    function forward(value) { sink(value) }
    forward(1); forward(2)`)
  assert.deepEqual(new Set(checked.leaves()?.map((one) => one.getText())), new Set(['1', '2']))
})

test('an entered wrapper can still exclude a particular guarded call', () => {
  const source = (tag: string) => `
    function sink(value) { return value }
    function custom(tag: string) {
      if (-1 === tag.indexOf('-')) return false
      return true
    }
    function forward(value, tag) {
      if (custom(tag)) sink(value)
    }
    function tagValue() { return ${JSON.stringify(tag)} }
    forward('guarded', tagValue())
    sink('direct')
  `
  assert.deepEqual(
    inspect(source('style'))
      .raw()
      ?.map((value) => value.getText()),
    ["'direct'"]
  )
  assert.deepEqual(
    new Set(
      inspect(source('custom-style'))
        .leaves()
        ?.map((value) => value.getText())
    ),
    new Set(["'guarded'", "'direct'"])
  )
})

test('opaque and exported wrappers keep their exact local arguments possible', () => {
  for (const exposure of ['export { unused }', 'declare function expose(value: unknown): void; expose(unused)']) {
    const checked = inspect(`function sink(value) { return value }
      function unused() { sink('possible') }
      sink(1); ${exposure}`)
    assert.deepEqual(new Set(checked.raw()?.map((value) => value.getText())), new Set(["'possible'", '1']), exposure)
  }
})

test('recursive wrapper execution is not an unentered witness', () => {
  const checked = inspect(`function sink(value) { return value }
    function recursive(value) { sink(value); recursive(value) }`)
  assert.deepEqual(
    checked.raw()?.map((value) => value.getText()),
    ['value']
  )
})

test('parameter writes and omitted actual arguments keep their unsupported frames open', () => {
  for (const source of [
    'function sink(value) { return value } sink()',
    'function sink(value) { return value; value = 2 } sink(1)',
    'function sink(value = 2) { return value } sink(1)'
  ])
    assert.equal(inspect(source).raw(), null, source)
})

test('receiver origins can bound an unchanged parameter without closing sibling arguments', () => {
  const source = 'function sink(value: unknown, other?: unknown) { return value }'
  assert.deepEqual(
    inspect(source + 'declare function open(): unknown; sink({ first: true }, open()); sink({ second: true });').directUpperBound(),
    ['{ first: true }', '{ second: true }']
  )
  assert.equal(inspect(source + 'declare function escape(fn: unknown): void; escape(sink); sink({});').directUpperBound(), null)
  assert.equal(inspect(source + 'sink();').directUpperBound(), null)
  assert.equal(inspect('function sink(value: unknown) { return (value = {}) } sink({});').directUpperBound(), null)
})
