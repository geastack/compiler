import { nativeOptimization } from '../scripts/native-optimization.mjs'
import { executableSuffix } from './executable-suffix.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { compile } from '../dist/compiler.js'
import { nodeOfOperation } from '../dist/identity/ids.js'
import { noPluginCapabilities } from '../dist/plugins/model.js'
import { createCommonJsWrapperIdentity } from '../dist/semantics/commonjs-wrapper.js'

const root = resolve(import.meta.dirname, '..')
const fixture = (name) => resolve(root, 'test/fixtures/commonjs-module-record', name)
const nodeModuleDeclarations = resolve(root, 'node_modules/@types/node/module.d.ts')

const commonJsGlobals = () =>
  new Map(
    ['require', 'exports', 'module'].map((name) => [
      name,
      {
        global: name,
        declarationName: name,
        declarationFileName: fixture('host-wrapper.d.ts'),
        compatibleDeclarations: [{ declarationName: name, declarationFileName: nodeModuleDeclarations }]
      }
    ])
  )

// This fixture host states only wrapper authentication. The module-record
// behavior is compiler-owned; a host does not install an implementation or a
// manifest capability for it.
const commonJsHost = () => ({
  name: 'commonjs-test-host',
  instantiate: () => ({
    producers: () => [],
    lower: () => false,
    capabilities: {
      ...noPluginCapabilities,
      commonJsGlobals: commonJsGlobals()
    }
  })
})

const hostWrapper = `
export {}
declare global {
  var require: (specifier: string) => any
  var exports: any
  var module: { exports: any }
}
`

const positiveRequireFixtures = [
  'require-alias-stable.ts',
  'require-bind-safe-callbacks-remain-static.ts',
  'require-safe-callbacks-remain-static.ts'
]

const negativeRequireFixtures = [
  { name: 'require-array-destructure-alias-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-apply-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-bind-escape-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-bind-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-call-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-callable-alias-shadow-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-callable-destructure-shadow-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-container-escape-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-default-destructure-alias-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-destructured-apply-global-taint-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-destructured-bind-global-taint-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-destructured-call-global-taint-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-extracted-apply-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-extracted-bind-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-extracted-call-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-factory-return-escape-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-function-prototype-alias-write-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-function-prototype-apply-define-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-function-prototype-assign-accessor-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-function-prototype-bind-delete-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-function-prototype-call-write-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-function-prototype-computed-write-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-function-prototype-define-properties-accessor-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-invocation-cycle-known-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-mutable-alias-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-mutual-invocation-cycle-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-mutated-container-direct-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-mutated-container-escape-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-nested-destructure-alias-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-object-destructure-alias-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-ordinary-apply-method-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-ordinary-bind-method-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-ordinary-call-method-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-pattern-write-must-refuse.ts', accepted: 0, refused: 2 },
  { name: 'require-reassigned-must-refuse.ts', accepted: 1, refused: 1 },
  { name: 'require-rest-destructure-alias-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-shadowed-function-call-writer-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-shorthand-assignment-write-must-refuse.ts', accepted: 0, refused: 1 },
  { name: 'require-self-invocation-cycle-must-refuse.ts', accepted: 0, refused: 1 }
]

const files = {
  'host-wrapper.d.ts': hostWrapper,
  'entry.ts': `
const cacheOne = require('./cache')
const cacheTwo = require('./cache')
if (cacheOne !== cacheTwo || cacheOne.token !== cacheTwo.token) throw new Error('CommonJS cache identity')

const load = require
const aliasCache = load('./cache')
if (aliasCache !== cacheOne) throw new Error('CommonJS alias require owner')

function genericLoad<T>(value: T) { return require('./cache') }
if (genericLoad(1) !== cacheOne || genericLoad('two') !== cacheOne) throw new Error('CommonJS specialization ownership')

const cycleA = require('./cycle-a')
const cycleB = require('./cycle-b')
if (cycleA.observed !== 'b' || cycleB.observed !== 'a') throw new Error('CommonJS partial cycle exports')

const replacement = require('./replacement')
if (replacement.after !== 2 || replacement.before !== undefined || replacement.late !== undefined || replacement.lexical !== undefined)
  throw new Error('CommonJS exports alias')

const descriptor = require('./descriptor')
if (descriptor.direct !== 1 || descriptor.computed !== 2 || descriptor.deleted !== undefined || descriptor.described !== 4)
  throw new Error('CommonJS module.exports property cell')

const selfRecord = require('./self')
if (selfRecord.partial !== 'seed' || selfRecord.done !== true) throw new Error('CommonJS self require')

const strictDelete = require('./strict-delete-module-exports')
if (!strictDelete.threw || strictDelete.locked !== true) throw new Error('CommonJS strict module.exports delete')

const loaderSnapshot = require
require = (specifier) => ({ replacement: specifier })
const snapshotted = loaderSnapshot('./cache')
if (snapshotted !== cacheOne) throw new Error('CommonJS require snapshot')
`,
  'cache.ts': `
export {}
module.exports = { token: {} }
`,
  'cycle-a.ts': `
export {}
exports.name = 'a'
const peer = require('./cycle-b')
exports.observed = peer.name
`,
  'cycle-b.ts': `
export {}
exports.name = 'b'
const peer = require('./cycle-a')
exports.observed = peer.name
`,
  'replacement.ts': `
export {}
exports.before = 1
module.exports = { after: 2 }
exports.late = 3
exports = { lexical: 4 }
;({ exports } = { exports: { destructured: 5 } })
;[exports] = [{ arrayDestructured: 6 }]
for (exports of [{ loopAssigned: 7 }]) break
`,
  'descriptor.ts': `
export {}
module.exports = { direct: 1 }
const direct = module.exports.direct
module['exports'] = { computed: 2 }
const computed = module.exports.computed
delete module['exports']
const deleted = module.exports
Object.defineProperty(module, 'exports', { value: { described: 4 }, writable: true, enumerable: true, configurable: true })
module.exports = { direct, computed, deleted, described: module.exports.described }
`,
  'self.ts': `
export {}
exports.partial = 'seed'
const selfRecord = require('./self')
module.exports = { partial: selfRecord.partial, done: true }
`,
  'strict-delete-module-exports.ts': `
export {}
Object.defineProperty(module, 'exports', { value: { locked: true }, configurable: false })
let threw = false
try { delete module.exports } catch (error) { threw = error instanceof TypeError }
module.exports.threw = threw
`
}

const request = (sources = files) => ({
  rootFileNames: [
    fixture('entry.ts'),
    ...Object.keys(sources)
      .filter((name) => name.endsWith('.d.ts'))
      .map(fixture)
  ],
  projectFileName: null,
  sourceOverlay: new Map(Object.entries(sources).map(([name, text]) => [fixture(name), text])),
  plugins: [commonJsHost()]
})

test('absent properties of the CommonJS exports wrapper need no source allocation citation', () => {
  const entry = 'checked-entry.cjs'
  const sources = {
    'host-wrapper.d.ts': hostWrapper,
    [entry]: `// @ts-nocheck
      'use strict';
      var callbacks = require('./checked-dependency.cjs');
      console.log(callbacks.log, callbacks.disable);`,
    'checked-dependency.cjs': `// @ts-nocheck
      'use strict';
      exports.schedule = function () { return 1; };`
  }
  const result = compile({
    ...request(sources),
    rootFileNames: [fixture(entry), fixture('host-wrapper.d.ts')],
    javaScriptSources: true,
    statedModuleSet: true
  })
  assert.deepEqual(result.diagnostics.diagnostics, [])
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  const reads = [...result.graph.operations.values()].filter(
    (operation) =>
      operation.family === 'property' &&
      operation.internalMethod === 'get' &&
      ['callbacks.log', 'callbacks.disable'].includes(result.textOfNode(nodeOfOperation(operation.id)))
  )
  assert.equal(reads.length, 2)
  for (const read of reads) {
    assert.equal(read.nativeOwnSlot, undefined)
    assert.deepEqual(result.graph.structuralTypes.get(read.results[0].type)?.shape, { kind: 'primitive', primitive: 'undefined' })
  }
})

test('a directly imported CommonJS callable uses its closed source argument frame', () => {
  const entry = 'checked-entry.ts'
  const check = (observer) => {
    const sources = {
      'host-wrapper.d.ts': hostWrapper,
      [entry]: `import { build } from './checked-dependency.cjs'
        ${observer}
        console.log(build(42));`,
      'checked-dependency.cjs': `// @ts-nocheck
        'use strict';
        exports.build = function (value) { return value; };`
    }
    return compile({
      ...request(sources),
      rootFileNames: [fixture(entry), fixture('host-wrapper.d.ts')],
      javaScriptSources: true,
      statedModuleSet: true
    })
  }
  const closed = check('')
  assert.ok(closed.certificate, JSON.stringify(closed.refusals))
  const parameterRefusalOf = (result) =>
    result.refusals.find((refusal) => refusal.stage === 'census' && refusal.owner.includes('build(value)'))
  assert.equal(parameterRefusalOf(closed), undefined)
  const escaped = check('declare function observe(value: unknown): void; observe(build);')
  assert.match(parameterRefusalOf(escaped)?.key ?? '', /function-escapes/)
})

test('an unread CommonJS callable record leaves no argument writers in the retained program', () => {
  const entry = 'checked-entry.ts'
  const check = (read, member) => {
    const sources = {
      'host-wrapper.d.ts': hostWrapper,
      [entry]: `import { build${read ? ', helpers' : ''} } from './checked-dependency.cjs'
        console.log(build(42));
        ${read ? "console.log(helpers.build('foreign'));" : ''}`,
      'checked-dependency.cjs': `// @ts-nocheck
        'use strict';
        function call(value) { return value; }
        function helper(value) { return call(value); }
        var helpers = { build: ${member} };
        exports.helpers = helpers;
        exports.build = function (value) { return call(value); };`
    }
    return compile({
      ...request(sources),
      rootFileNames: [fixture(entry), fixture('host-wrapper.d.ts')],
      javaScriptSources: true,
      statedModuleSet: true
    })
  }
  const helperPublication = (result) =>
    [...result.graph.operations.values()].some((operation) => result.textOfNode(nodeOfOperation(operation.id)) === 'exports.helpers')
  const forwardingCallCount = (result) =>
    [...result.graph.operations.values()].filter(
      (operation) => operation.family === 'invocation' && result.textOfNode(nodeOfOperation(operation.id)) === 'call(value)'
    ).length
  const closed = check(false, 'helper')
  assert.ok(closed.certificate, JSON.stringify(closed.refusals))
  assert.equal(helperPublication(closed), false)
  assert.equal(forwardingCallCount(closed), 1)
  const observed = check(true, 'helper')
  assert.equal(helperPublication(observed), true)
  assert.equal(forwardingCallCount(observed), 2)
  assert.equal(helperPublication(check(false, 'observe(helper)')), true)
})

test('a checked require alias reads original CommonJS properties through the exports object', () => {
  const entry = 'checked-entry.cjs'
  const sources = {
    'host-wrapper.d.ts': hostWrapper,
    [entry]: `// @ts-nocheck
      'use strict';
      var callbacks = require('./checked-dependency.cjs');
      function dispatch(callback) { callbacks.schedule(1, callback); }
      let calls = 0;
      dispatch(function () { calls++; });
      if (calls !== 1) throw Error('the required callback was not invoked exactly once');`,
    'checked-dependency.cjs': `// @ts-nocheck
      'use strict';
      exports.schedule = function (priority, callback) { callback(); };`
  }
  const result = compile({
    ...request(sources),
    rootFileNames: [fixture(entry), fixture('host-wrapper.d.ts')],
    javaScriptSources: true,
    statedModuleSet: true
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  assert.ok(result.source)
  const exportedRead = [...result.graph.operations.values()].find(
    (operation) =>
      operation.family === 'property' &&
      operation.internalMethod === 'get' &&
      operation.operands.some(({ role, source }) => role === 'key' && source.kind === 'constant' && source.text === 'schedule')
  )
  assert.ok(exportedRead)
  assert.equal(exportedRead.resolvedBinding, undefined)
  compileAndRun(result, 'commonjs-checked-require-alias')
})

test('a stated module graph excludes unread CommonJS function exports from analysis', () => {
  const sources = {
    'host-wrapper.d.ts': hostWrapper,
    'entry.ts': `export {}; const dependency = require('./closed'); console.log(dependency.used);`,
    'closed.js': `'use strict'; exports.used = 7; exports.neverReadCallableExport = function () { return new Proxy({}, {}); };`
  }
  const input = { ...request(sources), javaScriptSources: true }
  const baseline = compile(input)
  assert.match(baseline.source ?? '', /neverReadCallableExport/)
  const result = compile({ ...input, statedModuleSet: true })
  assert.ok(result.source, JSON.stringify(result.diagnostics.diagnostics))
  assert.doesNotMatch(result.source, /neverReadCallableExport/)
})

test('revoking one CommonJS namespace pruning proof keeps an independent namespace pruned', () => {
  const sources = {
    'host-wrapper.d.ts': hostWrapper,
    'entry.ts': `export {};
      const before = require('./before');
      console.log(before.used);
      Object.defineProperty(Object.prototype, "blockedHidden", { set(value) { console.log(typeof value); } });
      const after = require('./after');
      console.log(after.used);`,
    'before.js': `'use strict'; exports.used = 1; exports.allowedHidden = function () { return 73; };`,
    'after.js': `'use strict'; exports.used = 2; exports.blockedHidden = function () { return 89; };`
  }
  const result = compile({ ...request(sources), javaScriptSources: true, statedModuleSet: true })
  const keys = [...result.graph.operations.values()]
    .filter((operation) => operation.family === 'property' && operation.internalMethod === 'set')
    .flatMap((operation) => operation.operands)
    .filter((operand) => operand.role === 'key' && operand.source.kind === 'constant')
    .map((operand) => operand.source.text)
  assert.ok(keys.some((key) => key.includes('blockedHidden')))
  assert.ok(!keys.some((key) => key.includes('allowedHidden')))
})

test('a closed named CommonJS export object keeps one native record across requires', () => {
  const sources = {
    'host-wrapper.d.ts': hostWrapper,
    'entry.ts': `export {}; const one = require('./closed'); const two = require('./closed');
      if (one.value !== 3 || one.bump() !== 1 || two.bump() !== 2) throw new Error('module record');`,
    'closed.js': `'use strict'; let calls = 0;
      exports.value = 2;
      exports.bump = function () { return ++calls; };
      exports.value = 3;`
  }
  const input = { ...request(sources), javaScriptSources: true, statedModuleSet: true }
  const result = compile(input)
  const loads = staticRequiresOf(result)
  assert.equal(loads.length, 2)
  const carriers = loads.map((load) => {
    assert.equal(load.commonJsRequire.nativeRecord, true)
    const carrier = result.representations.plan.selected.get(load.results[0].id)
    assert.equal(carrier?.kind, 'record')
    return carrier
  })
  assert.deepEqual(carriers[0], carriers[1])
  compileAndRun(result, 'commonjs-native-original-exports')

  const escaping = new Map(input.sourceOverlay)
  escaping.set(fixture('entry.ts'), `${sources['entry.ts']} declare function expose(value: unknown): void; expose(one);`)
  const opaque = compile({ ...input, sourceOverlay: escaping })
  assert.equal(
    staticRequiresOf(opaque).some((load) => load.commonJsRequire.nativeRecord === true),
    false
  )
})

test('a same-key CommonJS copy receives the original native config records', () => {
  const check = (otherEntries = '') => {
    const sources = {
      'host-wrapper.d.ts': hostWrapper,
      'entry.ts': `export {};
        const selected = require('./closed');
        function clicked() { return 1; }
        selected.copy();
        selected.copy({ onClick: clicked, className: 'button' });
        selected.copy({ className: 'group', 'aria-live': 'polite' });
        ${otherEntries}`,
      'closed.js': `// @ts-nocheck
        'use strict';
        exports.copy = function (config) {
          var key, props = {}, identifier = null;
          if (config != null)
            for (key in (void 0 !== config.key && (identifier = '' + config.key), config))
              config.hasOwnProperty(key) && key !== 'key' && (props[key] = config[key]);
          props.children = 'nested';
          return { identifier, props };
        };`
    }
    return compile({ ...request(sources), javaScriptSources: true, statedModuleSet: true, includeIr: true })
  }
  const donorOf = (result) =>
    result.irBodies
      ?.flatMap((body) => [...body.blocks.values()].flatMap((block) => block.operations))
      .find((one) => one.kind === 'get' && one.provenKeyTexts?.includes('onClick'))
  const closed = check()
  const donor = donorOf(closed)
  assert.equal(donor?.receiver.representation.kind, 'optional')
  assert.equal(donor?.receiver.representation.absence, 'undefined')
  assert.equal(donor?.nativeFieldViewRead?.originalAllocationRead, true)
  assert.deepEqual(closed.emissionRefusals, [])
  assert.equal(donorOf(check('declare const opaque: unknown; selected.copy(opaque);'))?.nativeFieldViewRead, undefined)
})

test('native CommonJS slots separate earlier absent reads from later prototype mutation', () => {
  const patch = `Object.defineProperty(Object.prototype, "laterValue", { get() { return 7; } });`
  const inspectOrder = (beforeProbe) => {
    const sources = {
      'host-wrapper.d.ts': hostWrapper,
      'entry.ts': `export {};
        const api = require('./point-slots');
        ${beforeProbe ? patch : ''}
        const observed = api.laterValue;
        ${beforeProbe ? '' : patch}
        if (typeof observed !== "${beforeProbe ? 'number' : 'undefined'}" || api.ready !== 42)
          throw new Error('module record timing');`,
      'point-slots.js': "'use strict'; exports.ready = 42;"
    }
    return compile({ ...request(sources), javaScriptSources: true, statedModuleSet: true })
  }
  const late = inspectOrder(false)
  const load = staticRequiresOf(late)[0]
  assert.equal(load?.commonJsRequire.nativeRecord, true)
  assert.equal(late.representations.plan.selected.get(load.results[0].id)?.kind, 'record')
  assert.ok([...late.graph.operations.values()].some((op) => op.family === 'property' && op.normalResult === 'undefined'))
  assert.equal(late.source, null)
  assert.ok(late.certification.refusals.some((refusal) => refusal.key === 'call-abi:object-value-conversions'))

  const early = inspectOrder(true)
  assert.equal(
    staticRequiresOf(early).some((load) => load.commonJsRequire.nativeRecord === true),
    false
  )
  assert.ok(![...early.graph.operations.values()].some((op) => op.family === 'property' && op.normalResult === 'undefined'))
})

test('native CommonJS slots run through a later opaque export mutation', () => {
  const sources = {
    'host-wrapper.d.ts': hostWrapper,
    'entry.ts': `export {};
      const api = require('./point-slots');
      const observed = api.laterValue;
      const opaque = require('./opaque-slots');
      Reflect.set(opaque, "laterValue", 7);
      if (typeof observed !== "undefined" || api.ready !== 42 || opaque.laterValue !== 7)
        throw new Error('module record timing');`,
    'point-slots.js': "'use strict'; exports.ready = 42;",
    'opaque-slots.js': "'use strict'; exports.seed = 0;"
  }
  const result = compile({ ...request(sources), javaScriptSources: true, statedModuleSet: true })
  assert.deepEqual(
    staticRequiresOf(result).map((load) => load.commonJsRequire.nativeRecord === true),
    [true, false]
  )
  compileAndRun(result, 'commonjs-native-timed-original-exports')
})

const compileRequireFixture = (name) =>
  compile(
    request({
      'host-wrapper.d.ts': hostWrapper,
      'entry.ts': readFileSync(fixture(name), 'utf8')
    })
  )

const compilePhysicalFixture = (name) =>
  compile({
    rootFileNames: [fixture(name)],
    projectFileName: null,
    javaScriptSources: true,
    plugins: [commonJsHost()]
  })

const compileAndRun = (result, binaryName) => {
  assert.ok(result.source, JSON.stringify(result.diagnostics.diagnostics))
  const binary = resolve(root, 'measurements', `${binaryName}${executableSuffix}`)
  execFileSync(
    'clang++',
    [
      '-std=c++20',
      ...nativeOptimization('correctness'),
      '-fsanitize=address,undefined',
      `-I${resolve(root, 'src/targets/cpp/runtime')}`,
      '-x',
      'c++',
      '-',
      '-o',
      binary
    ],
    {
      input: `${result.source}\nint main() {
  try { __gea_top_level(); }
  catch (const gea::Value& error) {
    std::fprintf(stderr, "%s\\n", gea::host::runtimeErrorString(error).c_str());
    return 1;
  }
  catch (const std::exception& error) {
    std::fprintf(stderr, "%s\\n", error.what());
    return 1;
  }
  catch (...) { std::fprintf(stderr, "Unknown native exception\\n"); return 1; }
}\n`,
      stdio: ['pipe', 'pipe', 'inherit']
    }
  )
  execFileSync(binary, { stdio: ['ignore', 'pipe', 'inherit'] })
}

const staticRequiresOf = (result) =>
  [...result.graph.operations.values()].filter((operation) => operation.family === 'invocation' && operation.commonJsRequire !== undefined)

test('a mutable CommonJS record slot retains same-key callable layouts', () => {
  const entry = fixture('dispatcher-entry.cjs')
  const dependency = fixture('dispatcher-internal.cjs')
  const result = compile({
    rootFileNames: [entry, fixture('host-wrapper.d.ts')],
    projectFileName: null,
    javaScriptSources: true,
    statedModuleSet: true,
    requireModuleResolution: new Map([[entry, new Map([['./dispatcher-internal.cjs', dependency]])]]),
    plugins: [commonJsHost()],
    sourceOverlay: new Map([
      [
        dependency,
        `// @ts-nocheck
        'use strict';
        var internals = { current: null, extra: null };
        exports.shared = internals;
        exports.observe = function () { return internals.current.use(3); };`
      ],
      [
        entry,
        `// @ts-nocheck
        'use strict';
        var runtime = require('./dispatcher-internal.cjs');
        var internals = runtime.shared;
        function inactive() { return 0; }
        /** @param {number} state */
        function mount(state) { return state + 10; }
        /** @param {number} state */
        function update(state, extra = 20) { return state + extra; }
        var context = { use: inactive, effect: inactive };
        var first = { use: mount, effect: mount };
        var second = { use: update, effect: update };
        function push() {
          var previous = internals.current;
          internals.current = context;
          return previous === null ? context : previous;
        }
        function render(flag) {
          var previous = push();
          internals.current = flag ? first : second;
          var result = runtime.observe();
          internals.current = previous;
          return result;
        }
        internals.current = context;
        if (render(true) !== 13 || render(false) !== 23 || runtime.observe() !== 0) throw new Error('dispatcher selection');`
      ]
    ])
  })
  assert.ok(result.certificate)
  compileAndRun(result, 'commonjs-native-mutable-callable-record-slot')
})

const reassignmentDiagnosticsOf = (result) =>
  result.diagnostics.diagnostics.filter((diagnostic) =>
    diagnostic.message.includes('CommonJS require may have been reassigned before this call')
  )

test('every physical require fixture has an explicit CommonJS soundness expectation', () => {
  const physical = readdirSync(resolve(root, 'test/fixtures/commonjs-module-record'))
    .filter((name) => /^require-.*\.ts$/.test(name))
    .sort()
  assert.deepEqual([...positiveRequireFixtures, ...negativeRequireFixtures.map(({ name }) => name)].sort(), physical)
})

for (const name of positiveRequireFixtures) {
  test(`${name} preserves static CommonJS dispatch`, () => {
    const result = compileRequireFixture(name)
    assert.ok(result.source, JSON.stringify(result.diagnostics.diagnostics))
    assert.equal(staticRequiresOf(result).length, 1)
    assert.equal(reassignmentDiagnosticsOf(result).length, 0)
  })
}

for (const { name, accepted, refused } of negativeRequireFixtures) {
  test(`${name} refuses possibly reassigned CommonJS dispatch`, () => {
    const result = compileRequireFixture(name)
    assert.equal(result.source, null)
    assert.equal(staticRequiresOf(result).length, accepted, 'unexpected number of accepted static require calls')
    assert.equal(reassignmentDiagnosticsOf(result).length, refused, 'unexpected number of refused reassigned require calls')
  })
}

test('cyclic Function.prototype receiver resolution terminates and fails closed', () => {
  const result = compile(
    request({
      'host-wrapper.d.ts': hostWrapper,
      'entry.ts': `
let recursive = () => undefined
recursive = recursive.call(null)
recursive.call(null)
require('./cache')
function replaceLoader() { require = (specifier: string) => ({ specifier }) }
`,
      'cache.ts': `export {}; module.exports = { value: 1 }`
    })
  )
  assert.equal(result.source, null)
  assert.equal(staticRequiresOf(result).length, 0)
  assert.equal(reassignmentDiagnosticsOf(result).length, 1)
})

test('wrapper var redeclarations directly retain require, exports, and module identity', () => {
  for (const name of ['wrapper-var-redeclarations.ts', 'wrapper-var-redeclarations.cjs']) {
    const fileName = fixture(name)
    const program = ts.createProgram({
      rootNames: [fileName, fixture('host-wrapper.d.ts')],
      options: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.NodeNext,
        moduleResolution: ts.ModuleResolutionKind.NodeNext,
        allowJs: true,
        checkJs: false,
        skipLibCheck: true,
        types: ['node']
      }
    })
    const sourceFile = program.getSourceFile(fileName)
    assert.ok(sourceFile, name)
    const identity = createCommonJsWrapperIdentity(program.getTypeChecker(), program.getSourceFiles(), commonJsGlobals())
    const authenticated = new Set()
    const visit = (node) => {
      if (ts.isVariableDeclaration(node)) {
        const bind = (binding) => {
          if (ts.isIdentifier(binding)) {
            const classified = identity.classify(binding)
            if (classified.kind === 'wrapper') authenticated.add(`${binding.text}:${classified.global}`)
            return
          }
          for (const element of binding.elements) if (!ts.isOmittedExpression(element)) bind(element.name)
        }
        bind(node.name)
      }
      ts.forEachChild(node, visit)
    }
    visit(sourceFile)
    assert.deepEqual([...authenticated].sort(), ['exports:exports', 'module:module', 'require:require'], name)

    const result = compilePhysicalFixture(name)
    assert.equal(staticRequiresOf(result).length, 1, name)
    assert.equal(reassignmentDiagnosticsOf(result).length, 0, name)
  }
})

test('ESM source files never authenticate authored require redeclarations as a CommonJS wrapper', () => {
  for (const name of ['esm-local-wrapper.mjs', 'esm-package/local-wrapper.js']) {
    const result = compilePhysicalFixture(name)
    assert.equal(staticRequiresOf(result).length, 0, name)
  }
})

test('a physical CommonJS JavaScript scoped-package require keeps exact host provenance end to end', () => {
  const result = compilePhysicalFixture('scoped-require-js/index.js')
  assert.equal(staticRequiresOf(result).length, 1)
  assert.doesNotMatch(JSON.stringify(result.manifest), /Require@1/)
  assert.ok(result.source, JSON.stringify(result.diagnostics.diagnostics))
})

test('an optional CommonJS export read folds only with an intact prototype', () => {
  const run = (prefix = '') => {
    const input = request({
      'host-wrapper.d.ts': hostWrapper,
      'optional-entry.js': `'use strict'; ${prefix}
        const scheduler = require('./optional-scheduler.js')
        if (typeof scheduler.log !== 'undefined') throw new Error('missing optional export is defined')`,
      'optional-scheduler.js': "'use strict'; exports.priority = 1;"
    })
    return compile({ ...input, rootFileNames: [fixture('optional-entry.js'), fixture('host-wrapper.d.ts')], javaScriptSources: true })
  }
  const native = run()
  assert.ok(
    native.source,
    JSON.stringify({ diagnostics: native.diagnostics.diagnostics, lowering: native.loweringBlockers, refusals: native.emissionRefusals })
  )
  const foldsMissing = (result) =>
    [...result.graph.operations.values()].some((operation) => operation.family === 'property' && operation.normalResult === 'undefined')
  assert.equal(foldsMissing(native), true)
  assert.equal(foldsMissing(run('Object.defineProperty(Object.prototype, "log", {value: function () {}});')), false)
  compileAndRun(native, 'commonjs-optional-export')
})

test('authenticated callable and constructor exports emit matching native records and run without boxing', () => {
  const result = compilePhysicalFixture('record-native-runtime.js')
  assert.ok(result.source, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  const requireResults = staticRequiresOf(result)
  assert.equal(requireResults.length, 4)
  for (const operation of requireResults) {
    assert.equal(operation.commonJsRequire.nativeRecord, true)
    const value = operation.results.find((result) => result.role === 'value')
    assert.ok(value)
    assert.notEqual(result.representations.plan.selected.get(value.id)?.kind, 'dynamic')
  }
  const moduleBindings = [...result.graph.operations.values()].filter(
    (operation) => operation.family === 'binding' && operation.commonJs?.global === 'module'
  )
  const nativeModuleBindings = moduleBindings.filter((binding) => binding.commonJs.nativeRecord === true)
  // Both required modules and the root itself: the root's `module.exports`
  // write has no dynamic reader either, so its record is native too.
  assert.equal(nativeModuleBindings.length, 3)
  assert.equal(nativeModuleBindings.length, moduleBindings.length)
  for (const binding of nativeModuleBindings) {
    const value = binding.results.find((result) => result.role === 'value')
    assert.ok(value)
    const representation = result.representations.plan.selected.get(value.id)
    assert.equal(representation?.kind, 'record')
    assert.equal(representation.ownership, 'shared-refcount')
    assert.deepEqual(
      representation.fields.map((field) => field.key),
      ['exports']
    )
  }
  assert.match(result.source, /enum class Phase \{ fresh, loading, loaded \}/)
  assert.match(result.source, /inline gea::Ref<gea_record_[^(]+> gea_commonjs_record_/)
  assert.match(result.source, /inline (?!gea::Value)[^\n]+ gea_commonjs_module_/)
  assert.doesNotMatch(result.source, /gea::CallableObject<[^;]+> [^=]+ = gea::Value/)

  compileAndRun(result, 'commonjs-native-module-record')
})

test('multiple CommonJS exports writers retain the dynamic record boundary', () => {
  const result = compilePhysicalFixture('record-ambiguous-require.js')
  const operation = staticRequiresOf(result)[0]
  assert.ok(operation)
  const value = operation.results.find((result) => result.role === 'value')
  assert.ok(value)
  const shape = result.graph.structuralTypes.get(value.type)?.shape
  assert.equal(shape?.kind, 'primitive')
  assert.equal(shape.primitive, 'any')
})

for (const name of [
  'record-early-read-export.js',
  'record-alias-writer-export.js',
  'record-compound-writer-export.js',
  'record-define-property-export.js',
  'record-nested-writer-export.js',
  'record-cycle-early-a.js'
]) {
  test(`${name} cannot promote an ambiguous CommonJS module record`, () => {
    const result = compilePhysicalFixture(name)
    const nativeBindings = [...result.graph.operations.values()].filter(
      (operation) => operation.family === 'binding' && operation.commonJs?.nativeRecord === true
    )
    assert.deepEqual(nativeBindings, [])
  })
}

test('a require cycle reached only after assignment retains the final callable export proof', () => {
  const result = compilePhysicalFixture('record-cycle-late-a.js')
  const nativeBindings = [...result.graph.operations.values()].filter(
    (operation) => operation.family === 'binding' && operation.commonJs?.nativeRecord === true
  )
  assert.equal(nativeBindings.length, 1)
  assert.ok(result.source, JSON.stringify(result.diagnostics.diagnostics))
  assert.match(result.source, /enum class Phase \{ fresh, loading, loaded \}/)
  compileAndRun(result, 'commonjs-native-module-record-cycle')
})

test('an ambient module shape alone never promotes a CommonJS carrier', () => {
  const result = compile(
    request({
      'host-wrapper.d.ts': `
export {}
declare global {
  function ambientExport(value: number): number
  var require: (specifier: string) => any
  var exports: any
  var module: { exports: typeof ambientExport }
}
`,
      'entry.ts': `const shapedOnly = module; void shapedOnly`
    })
  )
  const read = [...result.graph.operations.values()].find(
    (operation) => operation.family === 'binding' && operation.action === 'read' && operation.commonJs?.global === 'module'
  )
  assert.ok(read)
  assert.equal(read.commonJs.nativeRecord, undefined)
  const value = read.results.find((candidate) => candidate.role === 'value')
  assert.ok(value)
  assert.equal(result.representations.plan.selected.get(value.id)?.kind, 'dynamic')
})

test('exact host declarations lower CommonJS wrappers to compiler-owned module records', () => {
  const result = compile(request())
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.ok(result.source)
  const requires = [...result.graph.operations.values()].filter(
    (operation) => operation.family === 'invocation' && operation.commonJsRequire !== undefined
  )
  assert.ok(requires.length >= 10)
  assert.match(result.source, /gea::commonjs::evaluate/)
  assert.match(result.source, /gea::commonjs::Scope/)
  assert.match(result.source, /gea_commonjs_module_/)
  assert.doesNotMatch(result.source, /Require@1/)
  assert.doesNotMatch(JSON.stringify(result.manifest), /commonjs|Require@1/)

  const binary = resolve(root, `measurements/commonjs-module-record${executableSuffix}`)
  execFileSync(
    'clang++',
    [
      '-std=c++20',
      ...nativeOptimization('correctness'),
      '-fsanitize=address,undefined',
      `-I${resolve(root, 'src/targets/cpp/runtime')}`,
      '-x',
      'c++',
      '-',
      '-o',
      binary
    ],
    {
      input: `${result.source}\nint main() { try { __gea_top_level(); } catch (...) { return 1; } }\n`,
      stdio: ['pipe', 'pipe', 'inherit']
    }
  )
  execFileSync(binary, { stdio: ['ignore', 'pipe', 'inherit'] })
})

// A static require's argument reaches String.prototype's component, and the
// ambient wrapper `require` states no host effect contract, so the global
// host-mutation census used to stamp `every` on the intrinsics that string
// reaches and re-run distrusting every intrinsic -- losing the
// `%TypedArray%.prototype[ Symbol.toStringTag ]` getter proof a binary-document
// serializer's `isUint8Array` depends on. The call is lowered to a module record with no
// operands and runs only the compiled module body, so it must not.
test('a static CommonJS require leaves the intrinsics the program relies on trusted', () => {
  const result = compile(
    request({
      'host-wrapper.d.ts': hostWrapper,
      'entry.ts': `
const record = require('./cache')
const tag = Object.prototype.toString.call(new Date(0))
const getter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), Symbol.toStringTag)!.get!
if (tag !== '[object Date]') throw new Error(tag)
if (getter.call(new Uint8Array(1)) !== 'Uint8Array') throw new Error('typed array tag')
if (record.value !== 1) throw new Error('record')
`,
      'cache.ts': `export {}; module.exports = { value: 1 }`
    })
  )
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.equal(staticRequiresOf(result).length, 1)
  compileAndRun(result, 'commonjs-require-intrinsics')
})

// A read of the wrapper `require` inside a function body the module never
// calls itself -- one only another module reaches, or a class method -- gets
// no entry state from the per-file reaching-definition pass. When the module
// never writes its `require` cell anywhere, that cell holds Node's loader for
// the module's whole lifetime, so those reads are static too. Before, they
// read as `ordinary`: a call of the ambient host `require`, which the global
// host-mutation census refused as a host native and answered by distrusting
// every intrinsic -- losing the typed-array tag getter proof below.
test('a require inside an uncalled function body is static when the module never writes require', () => {
  const result = compile({
    ...request({
      'host-wrapper.d.ts': hostWrapper,
      'entry.ts': `
const lib = require('./lib')
const tag = Object.prototype.toString.call(new Date(0))
const getter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), Symbol.toStringTag)!.get!
if (tag !== '[object Date]') throw new Error(tag)
if (getter.call(new Uint8Array(1)) !== 'Uint8Array') throw new Error('typed array tag')
if (lib.load().value !== 1 || lib.loader.get().value !== 1) throw new Error('function-body require')
`,
      'lib.ts': `
export {}
function load() { return require('./cache') }
class Loader { get() { return require('./cache') } }
module.exports = { load, loader: new Loader() }
`,
      'cache.ts': `export {}; module.exports = { value: 1 }`
    }),
    includeIr: true
  })
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.equal(staticRequiresOf(result).length, 3)
  assert.equal(
    staticRequiresOf(result).every((operation) => operation.commonJsRequire.nativeRecord === true),
    true
  )
  assert.equal(
    (result.irBodies ?? []).some((body) =>
      [...body.blocks.values()].some((block) =>
        block.operations.some(
          (operation) =>
            operation.kind === 'convert' &&
            ['class-ref', 'record', 'record-with-index', 'native-record-ref'].includes(operation.source.representation.kind) &&
            operation.result.representation.kind === 'dynamic' &&
            // A thrown value is JavaScript's own untyped carrier; the entry's
            // `throw new Error(...)` checks are that boundary, not the records.
            operation.result.representation.reason !== 'thrown-error-carrier'
        )
      )
    ),
    false,
    'the typed Loader and cache records must retain their native source allocations'
  )
  assert.doesNotMatch(result.source, /gea::Value::box\(gea::Value::Tag::Object,\s*(?:static_cast<)?gea::Ref<gea_class_/)
  compileAndRun(result, 'commonjs-require-function-body')
})

test('a module that writes require anywhere keeps its uncalled function-body requires off the static path', () => {
  const result = compile(
    request({
      'host-wrapper.d.ts': hostWrapper,
      'entry.ts': `const lib = require('./lib'); lib.load()`,
      'lib.ts': `
export {}
function load() { return require('./cache') }
function replace() { require = (specifier: string) => ({ replaced: specifier }) }
module.exports = { load, replace }
`,
      'cache.ts': `export {}; module.exports = { value: 1 }`
    })
  )
  const admitted = staticRequiresOf(result).map((operation) => operation.commonJsRequire.target)
  assert.equal(admitted.length, 1, "only the entry module's require is static")
})

// Node throws a catchable `MODULE_NOT_FOUND` error for a package that is not
// installed, and optional-dependency probes (a library's optional-peer loader) rely on
// catching it. A compiled binary contains exactly the modules its build
// found, so a static require of a package absent from the build throws that
// same error instead of refusing the program.
// Node loads a `.json` module through the CommonJS loader: `module.exports` is
// the parsed document, so `require('./package.json').version` is the string.
// A library reads its own package version this way for client metadata; the
// ES `export default` spelling left the required module's exports empty.
test('a static require of a JSON document answers the parsed document as module.exports', () => {
  const result = compile(
    request({
      'host-wrapper.d.ts': hostWrapper,
      'pkg.json': '{ "name": "demo", "version": "7.1.1", "nested": { "list": [1, 2, 3] } }',
      'entry.ts': `
const pkg = require('./pkg.json')
const again = require('./pkg.json')
if (pkg !== again) throw new Error('JSON module cache identity')
const version: string = pkg.version
if (version !== '7.1.1') throw new Error('JSON version ' + String(version))
if (pkg.nested.list[1] !== 2) throw new Error('JSON nested value')
`
    })
  )
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  const requires = staticRequiresOf(result)
  assert.equal(requires.length, 2)
  compileAndRun(result, 'commonjs-require-json-module')
})

test('a static require of a package absent from the build throws a catchable MODULE_NOT_FOUND', () => {
  const result = compile(
    request({
      'host-wrapper.d.ts': hostWrapper,
      'entry.ts': `
function optional(): string {
  try {
    require('gea-definitely-absent-package/sub')
    return 'loaded'
  } catch (error) {
    const found = error as { code: string; message: string }
    return found.code + '|' + found.message
  }
}
const outcome = optional()
if (outcome !== "MODULE_NOT_FOUND|Cannot find module 'gea-definitely-absent-package/sub'") throw new Error(outcome)
const tag = Object.prototype.toString.call(new Date(0))
if (tag !== '[object Date]') throw new Error(tag)
`
    })
  )
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  const requires = staticRequiresOf(result)
  assert.equal(requires.length, 1)
  assert.equal(requires[0].commonJsRequire.target, null)
  assert.equal(requires[0].commonJsRequire.absentPackage, 'gea-definitely-absent-package/sub')
  assert.match(result.source, /gea::commonjs::absentPackage/)
  compileAndRun(result, 'commonjs-require-absent-package')
})

// A package the build installs for its types only (an application's
// devDependency) is absent from the production install the binary stands in
// for, so its require throws MODULE_NOT_FOUND although it IS installed here --
// and its code never enters the program.
test('a static require of a types-only package throws MODULE_NOT_FOUND and compiles none of it', () => {
  const result = compile({
    ...request({
      'host-wrapper.d.ts': hostWrapper,
      'entry.ts': `
let outcome = 'loaded'
try {
  require('conditional-choice')
} catch (error) {
  outcome = (error as { code: string }).code
}
if (outcome !== 'MODULE_NOT_FOUND') throw new Error(outcome)
`
    }),
    typesOnlyPackages: new Set(['conditional-choice'])
  })
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  const requires = staticRequiresOf(result)
  assert.equal(requires.length, 1)
  assert.equal(requires[0].commonJsRequire.target, null)
  assert.equal(requires[0].commonJsRequire.absentPackage, 'conditional-choice')
  assert.ok(![...result.sourceFileNames.values()].some((file) => file.includes('conditional-choice')))
  compileAndRun(result, 'commonjs-require-types-only-package')
})

// An optional-peer loader such as `getCloudMetadata()`: the absent peer's require
// throws, so the probe's only value is its `catch` arm's stub, and a call
// typed by the peer's own declarations -- `peer.instance({ ... })` -- is made
// on that stub, not on host code. The census must not stamp `Object` or
// `Object.prototype` for it, or a serializer's typed-array brand check (the getter of
// `%TypedArray%.prototype[@@toStringTag]`, reached through
// `Object.getOwnPropertyDescriptor`) loses its proof.
test('an absent optional peer hands its probe no value, so a call typed by its declarations taints no intrinsic', () => {
  const result = compile(
    request({
      'host-wrapper.d.ts': hostWrapper,
      'peer.d.ts': `
declare module 'gea-definitely-absent-peer' {
  export function instance(options: { property: string }): Promise<{ token: string }>
}
`,
      'entry.ts': `
type Peer = typeof import('gea-definitely-absent-peer') | { kModuleError: string }
function loadPeer(): Peer {
  try {
    const peer = require('gea-definitely-absent-peer')
    return peer
  } catch {
    return { kModuleError: 'missing' }
  }
}
async function token(): Promise<string> {
  const peer = loadPeer()
  if ('kModuleError' in peer) return peer.kModuleError
  const { token } = await peer.instance({ property: 'token' })
  return token
}
const getTag = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), Symbol.toStringTag)!.get!
const tag = (value: unknown) => getTag.call(value)
if (tag(new Uint8Array(1)) !== 'Uint8Array' || tag([1]) !== undefined) throw new Error('typed-array brand')
token().then((value) => {
  if (value !== 'missing') throw new Error(value)
})
`
    })
  )
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  compileAndRun(result, 'commonjs-require-absent-peer-stub')
})

// The same loader with the driver's `makeErrorModule` Proxy in its `catch`:
// the `return` of the required module never runs, so the loader returns only
// the proxy and its call results carry the proxy alone, never the peer's
// declared record arm beside it. With that arm still there, `peer.instance(...)`
// after the guard was a logical receiver no erased protocol could dispatch.
test('an absent optional peer loader returns only its error proxy, so the guarded call needs no record arm', () => {
  const result = compile(
    request({
      'host-wrapper.d.ts': hostWrapper,
      'peer.d.ts': `
declare module 'gea-definitely-absent-peer' {
  export function instance<T>(options: { property: string }): Promise<T>
}
`,
      'entry.ts': `
type Peer = typeof import('gea-definitely-absent-peer') | { kModuleError: Error }
function makeErrorModule(error: any) {
  const props = error ? { kModuleError: error } : {}
  return new Proxy(props, {
    get: (_: any, key: any) => {
      if (key === 'kModuleError') return error
      throw error
    },
    set: () => {
      throw error
    }
  })
}
function getPeer(): Peer {
  try {
    const peer = require('gea-definitely-absent-peer')
    return peer
  } catch (error) {
    return makeErrorModule(new Error('peer missing', { cause: error }))
  }
}
async function token(): Promise<string> {
  const peer = getPeer()
  if ('kModuleError' in peer) return peer.kModuleError.message
  const { token } = await peer.instance<{ token: string }>({ property: 'token' })
  return token
}
token().then((value) => {
  if (value !== 'peer missing') throw new Error(value)
})
`
    })
  )
  assert.ok(result.certificate, JSON.stringify([result.certification?.refusals, result.loweringBlockers, result.emissionRefusals]))
  compileAndRun(result, 'commonjs-require-absent-peer-proxy')
})

// The credential provider's shape: the loader's result is cached in a static
// field declared without an initializer (`_sdk ??= getSdk()`) and read through a
// static getter. The field's starting `undefined` is its absence, not another
// value of its declared type, so the cache holds the proxy (or nothing) and
// the guarded method call still needs no record arm.
test('an absent optional peer cached in an uninitialized static field holds only its error proxy', () => {
  const result = compile(
    request({
      'host-wrapper.d.ts': hostWrapper,
      'peer.d.ts': `
declare module 'gea-definitely-absent-sdk' {
  export function fromChain(options: { region: string }): () => Promise<string>
}
`,
      'entry.ts': `
type Sdk = typeof import('gea-definitely-absent-sdk') | { kModuleError: Error }
function makeErrorModule(error: any) {
  const props = error ? { kModuleError: error } : {}
  return new Proxy(props, {
    get: (_: any, key: any) => {
      if (key === 'kModuleError') return error
      throw error
    },
    set: () => {
      throw error
    }
  })
}
function getSdk(): Sdk {
  try {
    const sdk = require('gea-definitely-absent-sdk')
    return sdk
  } catch (error) {
    return makeErrorModule(new Error('sdk missing', { cause: error }))
  }
}
class Provider {
  private static _sdk: ReturnType<typeof getSdk>
  static get sdk() {
    Provider._sdk ??= getSdk()
    return Provider._sdk
  }
  credentials(region: string): () => Promise<string> {
    if ('kModuleError' in Provider.sdk) throw Provider.sdk.kModuleError
    return Provider.sdk.fromChain({ region })
  }
}
let message = 'no throw'
try {
  new Provider().credentials('eu')
} catch (error) {
  message = (error as Error).message
}
if (message !== 'sdk missing') throw new Error(message)
`
    })
  )
  assert.ok(result.certificate, JSON.stringify([result.certification?.refusals, result.loweringBlockers, result.emissionRefusals]))
  compileAndRun(result, 'commonjs-require-absent-peer-static-cache')
})

test('an absent optional peer behind a statically cached loader and an overloaded local type holds only its error proxy', () => {
  const result = compile(
    request({
      'host-wrapper.d.ts': hostWrapper,
      'entry.ts': `
export {}
type CredentialProvider = {
  fromChain(this: void, options: { clientConfig: { region: string } }): () => Promise<string>
  fromChain(this: void): () => Promise<string>
}
class MissingDependencyError extends Error {
  dependencyName: string
  constructor(message: string, options: { cause: unknown; dependencyName: string }) {
    super(message, { cause: options.cause })
    this.dependencyName = options.dependencyName
  }
}
type ZstdLib = { compress(buf: Uint8Array, level?: number): Promise<Uint8Array> }
function getZstd(): ZstdLib | { kModuleError: MissingDependencyError } {
  let zstd: ZstdLib | { kModuleError: MissingDependencyError }
  try {
    zstd = require('gea-definitely-absent-zstd')
  } catch (error) {
    zstd = makeErrorModule(new MissingDependencyError('zstd missing', { cause: error, dependencyName: 'zstd' }))
  }
  return zstd
}
const zstd = getZstd()
async function compress(bytes: Uint8Array): Promise<Uint8Array> {
  if ('kModuleError' in zstd) throw zstd.kModuleError
  return await zstd.compress(bytes, 3)
}
function makeErrorModule(error: any) {
  const props = error ? { kModuleError: error } : {}
  return new Proxy(props, {
    get: (_: any, key: any) => {
      if (key === 'kModuleError') return error
      throw error
    },
    set: () => {
      throw error
    }
  })
}
function getSdk(): CredentialProvider | { kModuleError: MissingDependencyError } {
  try {
    const sdk = require('gea-definitely-absent-sdk')
    return sdk
  } catch (error) {
    return makeErrorModule(new MissingDependencyError('sdk missing', { cause: error, dependencyName: 'sdk' }))
  }
}
class Provider {
  private static _sdk: ReturnType<typeof getSdk>
  private _provider?: () => Promise<string>
  constructor(provider?: () => Promise<string>) {
    if (provider) this._provider = provider
  }
  static get sdk() {
    Provider._sdk ??= getSdk()
    return Provider._sdk
  }
  private get provider(): () => Promise<string> {
    if ('kModuleError' in Provider.sdk) throw Provider.sdk.kModuleError
    if (this._provider) return this._provider
    const region = String(Date.now() < 0 ? 'eu' : '')
    this._provider = region.length !== 0 ? Provider.sdk.fromChain({ clientConfig: { region } }) : Provider.sdk.fromChain()
    return this._provider
  }
  async credentials(): Promise<string> {
    return await this.provider()
  }
}
let message = 'no throw'
// Unknown code receives an instance: it can reach the constructor's static
// cell, but whatever it stores there is still one of this carrier's proxies.
const provider = new Provider()
const observe: any = JSON.parse('null')
observe?.(provider)
provider
  .credentials()
  .catch((error: unknown) => {
    message = (error as Error).message
  })
  .finally(() => {
    if (message !== 'sdk missing') throw new Error(message)
  })
compress(new Uint8Array(2)).catch((error: unknown) => {
  if ((error as MissingDependencyError).dependencyName !== 'zstd') throw new Error('zstd: ' + String(error))
})
`
    })
  )
  assert.ok(result.certificate, JSON.stringify([result.certification?.refusals, result.loweringBlockers, result.emissionRefusals]))
  compileAndRun(result, 'commonjs-require-absent-peer-overloaded-provider')
})

test('a relative require that resolves nothing stays a refusal rather than MODULE_NOT_FOUND', () => {
  const result = compile(
    request({
      'host-wrapper.d.ts': hostWrapper,
      'entry.ts': `try { require('./not-here.json') } catch {}`
    })
  )
  assert.equal(result.source, null)
  assert.match(JSON.stringify(result.diagnostics), /a static CommonJS require resolved no compiled source module/)
})

// Wrapper bindings are lexical: a function body reading `exports` runs under
// its own module's record even when it is called after that module finished
// evaluating, or while a different module is evaluating.
test('a function body reads its own module record after load and during another module evaluation', () => {
  const result = compile(
    request({
      'host-wrapper.d.ts': hostWrapper,
      'entry.ts': `
const late = require('./late')
if (late.read() !== 5) throw new Error('after load')
const other = require('./other')
if (other.seen !== 5) throw new Error('during another module')
`,
      'late.ts': `
export {}
exports.value = 5
exports.read = function () { return exports.value }
`,
      'other.ts': `
export {}
exports.value = 9
exports.seen = require('./late').read()
`
    })
  )
  assert.ok(result.source, JSON.stringify(result.diagnostics.diagnostics))
  compileAndRun(result, 'commonjs-lexical-record')
})

test('dynamic CommonJS specifiers remain rejected instead of inventing a module record', () => {
  const result = compile(
    request({
      'host-wrapper.d.ts': hostWrapper,
      'entry.ts': `const specifier = './cache'; require(specifier)`,
      'cache.ts': `export {}; module.exports = { value: 1 }`
    })
  )
  assert.equal(result.source, null)
  assert.match(JSON.stringify(result.diagnostics), /exactly one static string specifier/)
})

test('a direct require reached after reassignment fails closed while const snapshots remain static', () => {
  const result = compile(
    request({
      'host-wrapper.d.ts': hostWrapper,
      'entry.ts': `
const snapshot = require
require = (specifier) => ({ replacement: specifier })
snapshot('./cache')
require('./cache')
`,
      'cache.ts': `export {}; module.exports = { value: 1 }`
    })
  )
  assert.equal(result.source, null)
  assert.match(JSON.stringify(result.diagnostics), /CommonJS require may have been reassigned before this call/)
})

test('caller ambient wrapper declarations are never authenticated by name', () => {
  const result = compile(
    request({
      'host-wrapper.d.ts': hostWrapper,
      'caller-ambient.d.ts': `declare var require: (specifier: string) => any`,
      'entry.ts': `const invalid = require; const value = invalid('./cache')`,
      'cache.ts': `export {}; module.exports = { value: 1 }`
    })
  )
  const requires = [...result.graph.operations.values()].filter(
    (operation) => operation.family === 'invocation' && operation.commonJsRequire !== undefined
  )
  assert.equal(requires.length, 0)
  assert.equal(result.source, null)
  assert.match(JSON.stringify(result.diagnostics), /provenance did not resolve to the host-owned wrapper declaration/)
})

test('static CommonJS require resolves package exports under the require condition', () => {
  const result = compile(
    request({
      'host-wrapper.d.ts': hostWrapper,
      'entry.ts': `const selected = require('conditional-choice'); if (selected.branch !== 'require-branch') throw new Error('require condition')`
    })
  )
  assert.ok(result.source, JSON.stringify(result.diagnostics.diagnostics))
  assert.match(result.source, /require-branch/)
  assert.doesNotMatch(result.source, /import-branch/)
})

test('the native module record retries failed initialization and preserves aliases and cycle state', () => {
  const binary = resolve(root, `measurements/commonjs-module-record-runtime${executableSuffix}`)
  execFileSync(
    'clang++',
    [
      '-std=c++20',
      ...nativeOptimization('correctness'),
      '-fsanitize=address,undefined',
      `-I${resolve(root, 'src/targets/cpp/runtime')}`,
      '-x',
      'c++',
      '-',
      '-o',
      binary
    ],
    {
      input: `
#include "gea_runtime.h"
#include <cassert>
int main() {
  gea::commonjs::ModuleRecord left;
  gea::commonjs::ModuleRecord right;
  gea::Value leftBefore;
  gea::commonjs::evaluate(left, [&] {
    leftBefore = gea::commonjs::exports();
    leftBefore.setProperty(gea::PropertyKey::string("name"), gea::Value::box(gea::Value::Tag::String, std::string("left")));
    gea::Value partial = gea::commonjs::evaluate(right, [&] {
      gea::Value peer = gea::commonjs::evaluate(left, [] {});
      assert(gea::Value::strictEquals(peer, leftBefore));
      gea::commonjs::module().setProperty(gea::PropertyKey::string("exports"), gea::Value::object());
    });
    (void)partial;
    gea::commonjs::module().setProperty(gea::PropertyKey::string("exports"), gea::Value::object());
    assert(gea::Value::strictEquals(gea::commonjs::exports(), leftBefore));
  });
  assert(left.state == gea::commonjs::ModuleRecord::State::loaded);
  assert(right.state == gea::commonjs::ModuleRecord::State::loaded);

  gea::commonjs::ModuleRecord retry;
  int attempts = 0;
  try {
    gea::commonjs::evaluate(retry, [&] { ++attempts; throw 7; });
    assert(false);
  } catch (int value) {
    assert(value == 7);
  }
  assert(retry.state == gea::commonjs::ModuleRecord::State::fresh);
  const gea::Value recovered = gea::commonjs::evaluate(retry, [&] {
    ++attempts;
    gea::commonjs::module().setProperty(gea::PropertyKey::string("exports"), gea::Value::box(gea::Value::Tag::Number, 42.0));
  });
  assert(attempts == 2);
  assert(retry.state == gea::commonjs::ModuleRecord::State::loaded);
  assert(recovered.tag() == gea::Value::Tag::Number && recovered.as<double>() == 42.0);
}
`,
      stdio: ['pipe', 'pipe', 'inherit']
    }
  )
  execFileSync(binary, { stdio: ['ignore', 'pipe', 'inherit'] })
})

test('a returned scheduler record keeps its native ABI through a CommonJS alias', () => {
  const entry = 'scheduler-record-entry.cjs'
  const sources = {
    'host-wrapper.d.ts': hostWrapper,
    [entry]: `// @ts-nocheck
      'use strict';
      const scheduler = require('./scheduler-record-producer.cjs');
      const schedule = scheduler.schedule;
      const task = schedule(2, function () { console.log('ran'); }, 4);
      task.callback();
      const peek = scheduler.peek;
      console.log(task === peek());
      console.log(task.id, task.startTime, task.sortIndex);`,
    'scheduler-record-producer.cjs': `// @ts-nocheck
      'use strict';
      const queue = [];
      exports.peek = function () { return queue[0]; };
      exports.schedule = function (priority, callback, options) {
        let delay;
        switch (priority) {
          case 2: delay = 4; break;
          default: delay = 5;
        }
        priority = { id: 1, callback: callback, priority: priority, startTime: options, sortIndex: -1 };
        if (options > 0) priority.sortIndex = options + delay;
        else priority.sortIndex = delay;
        queue.push(priority);
        return priority;
      };`
  }
  const result = compile({
    ...request(sources),
    rootFileNames: [fixture(entry), fixture('host-wrapper.d.ts')],
    javaScriptSources: true,
    statedModuleSet: true,
    includeIr: true
  })
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.emissionRefusals, [])
  const producer = result.irBodies.find((body) => body.abi?.parameters.length === 3)
  assert.ok(producer?.abi)
  assert.ok(['record', 'native-record-ref'].includes(producer.abi.result.kind))
  const calls = result.irBodies.flatMap((body) => [...body.blocks.values()].flatMap((block) => block.operations))
  assert.ok(
    calls.some(
      (operation) =>
        operation.kind === 'call' && operation.result && ['record', 'native-record-ref'].includes(operation.result.representation.kind)
    )
  )
  const binary = resolve(root, `measurements/scheduler-export-record-return${executableSuffix}`)
  execFileSync(
    'clang++',
    ['-std=c++20', ...nativeOptimization('correctness'), `-I${resolve(root, 'src/targets/cpp/runtime')}`, '-x', 'c++', '-', '-o', binary],
    { input: `${result.source}\nint main() { __gea_top_level(); }\n`, env: { ...process.env, TMPDIR: resolve(root, 'measurements') } }
  )
  assert.equal(execFileSync(binary, { encoding: 'utf8' }), 'ran\ntrue\n1 4 8\n')
})
