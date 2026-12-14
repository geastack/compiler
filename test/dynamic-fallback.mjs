import { nativeOptimization } from '../scripts/native-optimization.mjs'
import { executableSuffix } from './executable-suffix.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { compile } from '../dist/compiler.js'

const root = resolve(import.meta.dirname, '..')
const fixture = resolve(root, 'test/runtime/dynamic-fallback.js')

test('a guarded reducer preserves its state through a closed loop and a private callable relay', () => {
  const run = (action, throughFormal, updaterType = '') =>
    compile({
      rootFileNames: [fixture],
      projectFileName: null,
      sourceOverlay: new Map([
        [
          fixture,
          `// @ts-nocheck
        export {};
        function reduce(state, action) {
          return typeof action === 'function' ? action(state) : action;
        }
        function run(actions${throughFormal ? ', reducer' : ''}) {
          let state = 0;
          for (let index = 0; index < actions.length; index++) {
            state = ${throughFormal ? 'reducer' : 'reduce'}(state, actions[index]);
          }
          return state;
        }
        ${updaterType}
        function increment(previous) { return previous + 1; }
        const actions = [increment, ${action}, increment];
        console.log(run(actions${throughFormal ? ', reduce' : ''}));
      `
        ]
      ]),
      includeIr: true,
      javaScriptSources: true
    })
  const abiOf = (result, name) => result.irBodies.find((body) => body.functionName === name).abi
  const leaves = (carrier) =>
    carrier.kind === 'optional'
      ? leaves(carrier.payload)
      : carrier.kind === 'tagged-union'
        ? carrier.arms.flatMap(({ value }) => leaves(value))
        : [carrier]
  const execute = (result, label) => {
    assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
    assert.deepEqual(result.emissionRefusals, [])
    const binary = resolve(root, `measurements/native-reducer-${label}${executableSuffix}`)
    execFileSync(
      'clang++',
      ['-std=c++20', ...nativeOptimization('correctness'), `-I${resolve(root, 'src/targets/cpp/runtime')}`, '-x', 'c++', '-', '-o', binary],
      { input: `${result.source}\nint main() { __gea_top_level(); }\n`, env: { ...process.env, TMPDIR: resolve(root, 'measurements') } }
    )
    return execFileSync(binary, { encoding: 'utf8' })
  }

  const numeric = run('7', false, '/** @param {number} previous */')
  assert.equal(abiOf(numeric, 'run').result.domain, 'number')
  assert.equal(abiOf(numeric, 'increment').parameters[0].value.domain, 'number')
  assert.doesNotMatch(numeric.source, /gea::Value::box\(gea::Value::Tag::Number/)
  assert.equal(execute(numeric, 'number'), '8\n')

  const mixed = run("'x'", true)
  for (const carrier of [abiOf(mixed, 'reduce').parameters[0].value, abiOf(mixed, 'reduce').result, abiOf(mixed, 'run').result]) {
    const arms = leaves(carrier)
    assert.ok(arms.some(({ kind, domain }) => kind === 'scalar' && domain === 'number'))
    assert.ok(arms.some(({ kind }) => kind === 'string'))
    assert.ok(arms.every(({ kind }) => kind !== 'dynamic'))
  }
  assert.equal(execute(mixed, 'mixed'), 'x1\n')

  const opaque = run(`JSON.parse('"x"')`, true)
  assert.equal(abiOf(opaque, 'reduce').parameters[1].value.kind, 'dynamic')
  assert.equal(abiOf(opaque, 'reduce').result.kind, 'dynamic')
})

test('a fresh returned array stores native field values alongside a callback', () => {
  const run = (annotation = '', extra = '') =>
    compile({
      rootFileNames: [fixture],
      projectFileName: null,
      sourceOverlay: new Map([
        [
          fixture,
          `// @ts-nocheck
        export {};
        function make(value) {
          const owner = { held: null };
          owner.held = value;
          return owner;
        }
        function callback() { console.log('callback'); }
        const actions = {
          execute: ${annotation} function () {
            const owner = make(7);
            return [owner.held, callback];
          }
        };
        const pair = actions.execute();
        ${extra}
        console.log(pair.length);
      `
        ]
      ]),
      includeIr: true,
      javaScriptSources: true
    })
  const leaves = (carrier) =>
    carrier.kind === 'optional'
      ? leaves(carrier.payload)
      : carrier.kind === 'tagged-union'
        ? carrier.arms.flatMap(({ value }) => leaves(value))
        : [carrier]
  const arrayResult = (result) => result.irBodies.find((body) => body.functionName === 'execute').abi.result
  const actual = run()
  assert.ok(actual.certificate, JSON.stringify(actual.refusals))
  assert.deepEqual(actual.emissionRefusals, [])
  const array = arrayResult(actual)
  assert.equal(array.kind, 'array-object')
  assert.ok(leaves(array.element).some(({ kind, domain }) => kind === 'scalar' && domain === 'number'))
  assert.ok(leaves(array.element).some(({ kind }) => kind === 'function-value-dispatch'))
  const mutated = arrayResult(run('', 'pair[0] = "later";'))
  assert.equal(mutated.kind, 'array-object')
  assert.equal(
    leaves(mutated.element).some(({ kind, domain }) => kind === 'scalar' && domain === 'number'),
    false
  )
  const authored = arrayResult(run('/** @returns {Array<null | (() => void)>} */'))
  assert.equal(authored.kind, 'array-object')
  assert.equal(
    leaves(authored.element).some(({ kind, domain }) => kind === 'scalar' && domain === 'number'),
    false
  )
})

test('mixed Number addition keeps native Number and String results and performs the original coercion', () => {
  const source = `// @ts-nocheck
    export {};
    function addOne(text) { return JSON.parse(text) + 1; }
    console.log(addOne('2'), addOne('"x"'));
    console.log(1 + JSON.parse('0', () => ({ valueOf() { console.log('once'); return 4; } })));
    try { console.log(JSON.parse('2', () => BigInt('8')) + 1); } catch (error) { console.log(error.name); }
    try { console.log(1 + JSON.parse('2', () => Symbol('x'))); } catch (error) { console.log(error.name); }
  `
  const result = compile({
    rootFileNames: [fixture],
    projectFileName: null,
    sourceOverlay: new Map([[fixture, source]]),
    javaScriptSources: true
  })
  assert.ok(result.source, JSON.stringify(result.refusals))
  const additionLines = result.source.split('\n').filter((line) => line.includes('gea::dynamicToPrimitive(') && line.includes('::ofArm<'))
  assert.equal(additionLines.length, 4)
  assert.ok(additionLines.every((line) => !line.includes('gea::Value::box')))
  const binary = resolve(root, `measurements/native-mixed-number-addition${executableSuffix}`)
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
      input: `${result.source}\nint main() { __gea_top_level(); }\n`,
      stdio: ['pipe', 'pipe', 'inherit']
    }
  )
  const expected = execFileSync(process.execPath, ['--input-type=module', '-'], { input: source, encoding: 'utf8' })
  assert.equal(execFileSync(binary, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }), expected)
})

test('a fused own-key query over a dynamic receiver has a native Boolean result', () => {
  const result = compile({
    rootFileNames: [fixture],
    projectFileName: null,
    javaScriptSources: true,
    statedModuleSet: true,
    sourceOverlay: new Map([
      [
        fixture,
        `// @ts-nocheck
      export {};
      function check(object, key) {
        if (object.hasOwnProperty(key)) console.log('own');
      }
      check({present: 1}, 'present');
      check({}, 'absent');
    `
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source, /bool (v\d+);[\s\S]*?\1 = gea::runtime::object::hasOwnProperty\(/)
})

test('negative-array source retains Proxy behavior and target identity in the C++ fallback', () => {
  const strict = compile({ rootFileNames: [fixture], javaScriptSources: true })
  // `ProxyConstructor` is claimed natively now (a handler literal's traps are
  // known statically), so the strict refusal is the source's own untyped
  // `array` parameter, not a missing boundary.
  assert.equal(strict.source, null)
  assert.doesNotMatch(JSON.stringify(strict.diagnostics), /ProxyConstructor@1 is missing/)
  const result = compile({ rootFileNames: [fixture], javaScriptSources: true, dynamicFallback: true })
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.ok(result.source)
  const binary = resolve(root, `measurements/dynamic-fallback${executableSuffix}`)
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
      input: `${result.source}\nint main() { try { __gea_top_level(); } catch (const gea::Value& error) { std::fprintf(stderr, "%s", gea::host::runtimeErrorString(error).c_str()); return 1; } }\n`,
      stdio: ['pipe', 'pipe', 'inherit']
    }
  )
  const expected = execFileSync(process.execPath, [fixture], { encoding: 'utf8' })
  assert.equal(execFileSync(binary, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }), expected)
})

test('prototype reassignment and prototype-method definition on a plain JS constructor function', () => {
  const file = resolve(root, 'test/runtime/dynamic-fallback-prototype.js')
  const result = compile({ rootFileNames: [file], javaScriptSources: true, dynamicFallback: true })
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics.filter((d) => d.severity === 'root')))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.ok(result.source)
  const binary = resolve(root, `measurements/dynamic-fallback-prototype${executableSuffix}`)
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
      input: `${result.source}\nint main() { try { __gea_top_level(); } catch (const gea::Value& error) { std::fprintf(stderr, "%s", gea::host::runtimeErrorString(error).c_str()); return 1; } }\n`,
      stdio: ['pipe', 'pipe', 'inherit']
    }
  )
  const expected = execFileSync(process.execPath, [file], { encoding: 'utf8' })
  assert.equal(execFileSync(binary, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }), expected)
})

const cases = [
  [
    'readonly return view',
    `/** @returns {ReadonlyArray<string>} */ function view(p){return p} const target=['a']; const p=new Proxy(target,{get(t,k,r){return k==='0'?'z':Reflect.get(t,k,r)}}); const readonly=view(p); console.log(readonly[0],target[0]);`
  ],
  [
    'array callbacks and sidecars',
    `import negativeArray from './negative-array.js'; const source=['a','b','c']; const p=negativeArray(source); const key=Symbol('key'); p[key]='symbol'; p.extra='extra'; console.log(p.map(value=>value+'!').join('|'),p.filter(value=>value==='b').join(','),p.slice(1).join(',')); console.log(p[key],Reflect.get(source,key),p.extra);`
  ],
  ['dynamic addition', `function add(a,b){return a+b} console.log(add(2,3),add('a',3));`],
  ['invalid target', `try { new Proxy(1,{}); } catch(e) { console.log(e.name); }`],
  [
    'frozen target invariant',
    `const target={x:7}; Object.freeze(target); const p=new Proxy(target,{get(){return 9}}); try { console.log(p.x); } catch(e) { console.log(e.name); }`
  ],
  ['own keys', `const target={x:7,y:8}; const p=new Proxy(target,{ownKeys(){return ['y','x']}}); console.log(Object.keys(p).join(','));`],
  [
    'shadowed builtins',
    `export {}; const Reflect={get(){return 17}}; class Proxy { constructor(target,handler){this.x=target.x} } const p=new Proxy({x:3},{}); console.log(p.x,Reflect.get());`
  ],
  [
    'typed object',
    `const target={count:1}; const proxy=new Proxy(target,{get(t,k,r){return k==='count'?9:Reflect.get(t,k,r)}}); console.log(proxy.count,target.count);`
  ],
  ['typed array', `const a=['a','b']; const p=new Proxy(a,{}); p[0]='z'; console.log(a[0],p[1]);`],
  [
    'handler receiver',
    `const target={count:1}; const handler={offset:3, get(t,k){return this.offset}}; const p=new Proxy(target,handler); console.log(p.count);`
  ],
  [
    'array method receiver',
    `import negativeArray from './negative-array.js'; const a=['a','b']; const p=negativeArray(a); console.log(p.push('c'), p[-1], a[2]); console.log(p.pop(),p.length);`
  ],
  [
    'nested proxies',
    `const target={x:7}; const p=new Proxy(new Proxy(target,{}),{get(t,k,r){return Reflect.get(t,k,r)}}); console.log(p.x);`
  ],
  [
    'has and delete traps',
    `const target={x:7}; const p=new Proxy(target,{has(t,k){return k==='other'},deleteProperty(t,k){return Reflect.deleteProperty(t,k)}}); console.log('other' in p); console.log(delete p.x,'x' in target);`
  ]
]
for (const [name, source] of cases) {
  test(`C++ fallback matches Node: ${name}`, () => {
    const file = resolve(root, 'test/runtime/dynamic-proxy-coverage.js')
    const result = compile({
      rootFileNames: [file],
      sourceOverlay: new Map([[file, source]]),
      javaScriptSources: true,
      dynamicFallback: true
    })
    assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics.filter((d) => d.severity === 'root')))
    assert.deepEqual(result.loweringBlockers, [])
    assert.deepEqual(result.emissionRefusals, [])
    const binary = resolve(root, `measurements/dynamic-fallback${executableSuffix}`)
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
        input: `${result.source}\nint main(){ try { __gea_top_level(); } catch (const gea::Value& e) { std::fprintf(stderr,"%s", gea::host::runtimeErrorString(e).c_str()); return 1; } }`,
        stdio: ['pipe', 'pipe', 'inherit']
      }
    )
    const expected = execFileSync(process.execPath, ['--input-type=module', '-e', source], {
      cwd: resolve(root, 'test/runtime'),
      encoding: 'utf8'
    })
    assert.equal(execFileSync(binary, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }), expected)
  })
}

test('the flag leaves a statically compilable program native', () => {
  const file = resolve(root, 'test/runtime/dynamic-proxy-coverage.js')
  const request = { rootFileNames: [file], javaScriptSources: true, sourceOverlay: new Map([[file, 'const n=3; console.log(n+4);']]) }
  const native = compile(request)
  const fallback = compile({ ...request, dynamicFallback: true })
  assert.ok(native.source)
  assert.equal(fallback.source, native.source)
  assert.deepEqual(fallback.dynamicFallback, { enabled: true, valueCount: 0 })
})

test('C++ proxy runtime preserves invariants, live handlers, receivers and revocation', () => {
  const binary = resolve(root, `measurements/dynamic-proxy-runtime${executableSuffix}`)
  execFileSync(
    'clang++',
    [
      '-std=c++20',
      ...nativeOptimization('correctness'),
      '-fsanitize=address,undefined',
      `-I${resolve(root, 'src/targets/cpp/runtime')}`,
      resolve(root, 'test/runtime/dynamic-proxy-runtime.cpp'),
      '-o',
      binary
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] }
  )
  execFileSync(binary, { stdio: ['ignore', 'pipe', 'inherit'] })
})

test('CLI ships the fallback runtime and links both C++ layouts', () => {
  const expected = execFileSync(process.execPath, [fixture], { encoding: 'utf8' })
  for (const layout of ['single', 'per-file']) {
    execFileSync(
      process.execPath,
      [
        resolve(root, 'dist/cli.js'),
        'compile',
        fixture,
        '--out-dir',
        resolve(root, 'measurements'),
        '--dynamic-fallback',
        '--translation-units',
        layout
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    )
    const files = readFileSync(resolve(root, 'measurements/geatsc-sources.txt'), 'utf8').trim().split('\n')
    const binary = resolve(root, `measurements/dynamic-fallback-cli${executableSuffix}`)
    execFileSync(
      'clang++',
      [
        '-std=c++20',
        ...nativeOptimization('correctness'),
        '-fsanitize=address,undefined',
        `-I${resolve(root, 'measurements')}`,
        ...files,
        '-x',
        'c++',
        '-',
        '-o',
        binary
      ],
      {
        input: 'extern void __gea_top_level(); int main() { __gea_top_level(); }\n',
        stdio: ['pipe', 'pipe', 'inherit']
      }
    )
    assert.equal(execFileSync(binary, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }), expected, layout)
  }
})

test('an optional native record sidecar store keeps its evaluated receiver', () => {
  const cases = [
    [
      'absent',
      `
      /** @param {{ id: number } | null} root */
      function update(root) { root.extra = null; return root; }
      try { console.log(update(null)); } catch { console.log('caught'); }
    `
    ],
    [
      'present',
      `
      /** @type {{ id: number } | null} */
      const root = JSON.parse('true') ? { id: 1 } : null;
      const original = root;
      root.extra = null;
      console.log(root === original, root.extra === null);
    `
    ]
  ]
  for (const [label, body] of cases) {
    const source = `// @ts-nocheck
export {};
${body}`
    const result = compile({
      rootFileNames: [fixture],
      projectFileName: null,
      sourceOverlay: new Map([[fixture, source]]),
      javaScriptSources: true
    })
    assert.deepEqual(result.refusals, [], label)
    assert.ok(result.source, JSON.stringify(result.diagnostics.diagnostics))
    const binary = resolve(root, `measurements/optional-native-record-sidecar-${label}${executableSuffix}`)
    execFileSync(
      'clang++',
      ['-std=c++20', ...nativeOptimization('correctness'), `-I${resolve(root, 'src/targets/cpp/runtime')}`, '-x', 'c++', '-', '-o', binary],
      {
        input: `${result.source}\nint main() { __gea_top_level(); }\n`,
        stdio: ['pipe', 'pipe', 'inherit']
      }
    )
    const expected = execFileSync(process.execPath, ['--input-type=module', '-'], { input: source, encoding: 'utf8' })
    assert.equal(execFileSync(binary, { encoding: 'utf8' }), expected, label)
  }
})

test('constructor storage relays original records alongside caught payloads', () => {
  const run = (extraWrite = '') =>
    compile({
      rootFileNames: [fixture],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          fixture,
          `// @ts-nocheck
        export {};
        function Frame(kind, pending) {
          this.kind = kind;
          this.pending = pending;
          this.memo = null;
          this.alternate = null;
        }
        function make(kind, pending) { return new Frame(kind, pending); }
        function clone(current, pending) {
          let next = current.alternate;
          if (next === null) {
            next = make(5, pending);
            next.alternate = current;
            current.alternate = next;
          } else {
            next.pending = pending;
          }
          next.memo = current.memo;
          return next;
        }
        function commit(unit) { unit.memo = unit.pending; }
        const props = {};
        props.children = 'before';
        function makeCaught() {
          try { throw JSON.parse('42'); }
          catch (reason) { return make(29, reason); }
        }
        const caught = makeCaught();
        commit(caught);
        console.log(caught.memo);
        const current = make(5, props);
        const next = clone(current, props);
        commit(next);
        props.children = 'after';
        ${extraWrite}
        const latest = clone(next, props);
        console.log(latest.memo === props, latest.memo.children);
      `
        ]
      ])
    })

  const mixed = run()
  assert.ok(mixed.certificate, JSON.stringify(mixed.diagnostics.diagnostics))
  assert.deepEqual(mixed.emissionRefusals, [])
  assert.match(mixed.source, /gea_union_\d+ pending;/)
  assert.match(mixed.source, /gea::Optional<gea_union_\d+> memo;/)
  const binary = resolve(root, `measurements/caught-constructor-slot-fixture${executableSuffix}`)
  execFileSync(
    'clang++',
    ['-std=c++20', ...nativeOptimization('correctness'), `-I${resolve(root, 'src/targets/cpp/runtime')}`, '-x', 'c++', '-', '-o', binary],
    { input: `${mixed.source}\nint main() { __gea_top_level(); }\n`, env: { ...process.env, TMPDIR: resolve(root, 'measurements') } }
  )
  assert.equal(execFileSync(binary, { encoding: 'utf8' }), '42\ntrue after\n')

  const caughtOwner = run(`
    function writeThroughException(owner) {
      try { throw owner; }
      catch (reason) { reason.memo = JSON.parse('17'); }
    }
    writeThroughException(next);
  `)
  assert.ok(
    !caughtOwner.source || !/gea::Optional<gea_union_\d+> memo;/.test(caughtOwner.source),
    'an open write through a caught owner must preclude closed storage sizing'
  )
})

test('a fresh returned array retains computed native values at erased positions', () => {
  const run = (action, replace = '') =>
    compile({
      rootFileNames: [fixture],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          fixture,
          `// @ts-nocheck
        export {};
        const hook = { memoizedState: 5, queue: { dispatch: function (value) { console.log(value); } } };
        function reduce(state, action) {
          return typeof action === 'function' ? action(state) : action;
        }
        function get(hook, action) {
          let value = hook.memoizedState;
          const dispatch = hook.queue.dispatch;
          value = reduce(value, action);
          return [value, dispatch];
        }
        function relay(hook, action) { return get(hook, action); }
        const dispatcher = { read: function () { return relay(hook, ${action}); } };
        ${replace}
        const pair = dispatcher.read();
        console.log(pair[0]);
      `
        ]
      ])
    })

  const result = run('value => value + 1')
  const resultCarrier = (compiled, name = 'get') => compiled.irBodies.find((body) => body.functionName === name).abi.result
  const leaves = (carrier) =>
    carrier.kind === 'optional'
      ? leaves(carrier.payload)
      : carrier.kind === 'tagged-union'
        ? carrier.arms.flatMap(({ value }) => leaves(value))
        : [carrier]
  const array = resultCarrier(result)
  assert.equal(array.kind, 'array-object')
  assert.deepEqual(resultCarrier(result, 'relay'), array)
  assert.deepEqual(resultCarrier(result, 'read'), array)
  const arms = leaves(array.element)
  assert.ok(arms.some(({ kind, domain }) => kind === 'scalar' && domain === 'number'))
  assert.ok(arms.some(({ kind }) => kind === 'function-value-dispatch'))
  assert.ok(arms.every(({ kind }) => kind !== 'dynamic'))
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.emissionRefusals, [])
  const binary = resolve(root, `measurements/fresh-erased-return-array${executableSuffix}`)
  execFileSync(
    'clang++',
    ['-std=c++20', ...nativeOptimization('correctness'), `-I${resolve(root, 'src/targets/cpp/runtime')}`, '-x', 'c++', '-', '-o', binary],
    { input: `${result.source}\nint main() { __gea_top_level(); }\n`, env: { ...process.env, TMPDIR: resolve(root, 'measurements') } }
  )
  assert.equal(execFileSync(binary, { encoding: 'utf8' }), '6\n')

  const opaque = resultCarrier(run("JSON.parse('7')"))
  assert.equal(opaque.kind, 'array-object')
  assert.equal(opaque.element.kind, 'dynamic')

  const replacement = run('value => value + 1', "dispatcher.read = function () { return [JSON.parse('8')]; };")
  const caller = replacement.irBodies.find((body) => body.abi === null)
  const invocation = [...caller.blocks.values()]
    .flatMap((block) => block.operations)
    .find((op) => op.kind === 'call' && op.result.representation.kind === 'array-object')
  assert.equal(invocation?.result.representation.element.kind, 'dynamic')
})

test('a mutable native field retains its numeric arm at a private comparison', () => {
  const run = (annotation = '') =>
    compile({
      rootFileNames: [fixture],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          fixture,
          `// @ts-nocheck
        export {};
        const cursor = { current: null };
        ${annotation}
        function isOne(value) { return 1 === value; }
        function run(next) {
          cursor.current = next;
          return isOne(cursor.current);
        }
        console.log(run(1), run(null), run(2));
      `
        ]
      ])
    })

  const compiled = run()
  const input = (result) => result.irBodies.find((body) => body.functionName === 'isOne').abi.parameters[0].value
  assert.deepEqual(input(compiled), { kind: 'optional', payload: { kind: 'scalar', domain: 'number' }, absence: 'null' })
  assert.ok(compiled.certificate, JSON.stringify(compiled.diagnostics.diagnostics))
  assert.deepEqual(compiled.emissionRefusals, [])
  const binary = resolve(root, `measurements/native-slot-formal-relay${executableSuffix}`)
  execFileSync(
    'clang++',
    ['-std=c++20', ...nativeOptimization('correctness'), `-I${resolve(root, 'src/targets/cpp/runtime')}`, '-x', 'c++', '-', '-o', binary],
    { input: `${compiled.source}\nint main() { __gea_top_level(); }\n`, env: { ...process.env, TMPDIR: resolve(root, 'measurements') } }
  )
  assert.equal(execFileSync(binary, { encoding: 'utf8' }), 'true false false\n')
  assert.equal(input(run('/** @param {null} value */')).kind, 'null')
})
