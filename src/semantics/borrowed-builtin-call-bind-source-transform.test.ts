import assert from 'node:assert/strict'
import { test } from 'node:test'
import { borrowedBuiltinCallBindSourceTransform as transform } from './borrowed-builtin-call-bind-source-transform.js'
import {
  borrowedBuiltinCallBindSourceTransformWithProtocols,
  capturedObjectAssignSourceTransform,
  prototypeAssignReceiverSourceTransform
} from './borrowed-builtin-call-bind-source-transform.js'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import { compile } from '../compiler.js'
import ts from 'typescript'
import { linkTransformedCapture, transformedAssignmentCaptureOf } from './source-transform-capture.js'
import { createProgram } from './program.js'

test('Object tag calls retain the builtin and all argument evaluations', () => {
  const text = 'Object.prototype.toString.call(null, effect()); Object.prototype.toString.call([1]);'
  assert.equal(transform({ fileName: 'tags.js', text }), null)
})

test('Function source borrows check the receiver, convert it, and keep their prototype requirements', () => {
  const text = 'export const key = (value: unknown): string => Function.prototype.toString.call(value)'
  const transformed = borrowedBuiltinCallBindSourceTransformWithProtocols({ fileName: 'key.ts', text })
  assert.ok(transformed)
  assert.match(transformed.text, /typeof gea_function_source !== 'function'\) throw new TypeError/)
  assert.match(transformed.text, /return String\(gea_function_source\) \}\)\(value\)/)
  assert.deepEqual(transformed.protocols, [{ intrinsic: 'Function', prototypeKeys: ['toString', 'call'] }])
  const shadowed =
    'const String = (value: unknown) => value\nexport const key = (value: unknown) => Function.prototype.toString.call(value)'
  assert.equal(borrowedBuiltinCallBindSourceTransformWithProtocols({ fileName: 'shadow.ts', text: shadowed }), null)
})

test('a private factory checks copied prototype methods against the instance', () => {
  const source = `
    export {}
    const initial = Date.now()
    const assign = Object.assign
    function factory() {
      function Item(value) { this.value = value }
      assign(Item.prototype, {read: function () {return this.value}})
      return Item
    }
    const ItemType = factory()
    console.log(new ItemType(initial).read())
  `
  const transformed = prototypeAssignReceiverSourceTransform({ fileName: 'factory.js', text: source })
  assert.ok(transformed)
  assert.match(transformed.text, /Object\.assign\(Item\.prototype, \{read: \/\*\* @this \{Item\}/)
  assert.match(transformed.text, /@gea-inferred-prototype-receiver/)
  assert.deepEqual(transformed.protocols, [{ intrinsic: 'Object', member: 'assign' }])
  assert.equal(
    prototypeAssignReceiverSourceTransform({
      fileName: 'factory.js',
      text: source.replace('const initial =', 'const early = factory(); const initial =')
    }),
    null
  )
  assert.equal(
    prototypeAssignReceiverSourceTransform({
      fileName: 'factory.js',
      text: source.replace('const ItemType = factory()', 'const exposed = factory')
    }),
    null
  )
})

test('a nested prototype factory uses its own copy binding', () => {
  const source = `
    const loadFirst = () => { const assign = Object.assign; return assign({}, { first: 1 }); };
    const loadSecond = () => {
      let assign = Object.assign;
      function factory() {
        function Item(value) { this.value = value; }
        assign(Item.prototype, { read: function () { return this.value; } });
        return Item;
      }
      const ItemType = factory();
      return new ItemType(2).read();
    };
  `
  const result = prototypeAssignReceiverSourceTransform({ fileName: 'bundle.js', text: source })
  assert.ok(result)
  assert.match(result.text, /assign\(Item\.prototype, \{ read: \/\*\* @this \{Item\}/)
  assert.equal(
    prototypeAssignReceiverSourceTransform({
      fileName: 'bundle.js',
      text: source.replace('const ItemType =', 'assign ||= alternate; const ItemType =')
    }),
    null
  )
})

test('bound Object tag calls retain the builtin, including an absent receiver', () => {
  const text = 'var tag = Function.prototype.call.bind(Object.prototype.toString); tag([1]); tag();'
  const actual = transform({ fileName: 'tags.js', text })
  assert.match(actual!, /Object\.prototype\.toString\.call\(\[1\]\)/)
  assert.match(actual!, /Object\.prototype\.toString\.call\(\)/)
  assert.doesNotMatch(actual!, /\[1\]\.toString/)
})

test('a shadowed Function cannot authenticate a bound builtin by spelling', () => {
  const text = 'function local(Function) { var tag = Function.prototype.call.bind(Object.prototype.toString); tag([]) }'
  assert.equal(transform({ fileName: 'tags.js', text }), null)
})

test('mutated call or bind keeps the original captured builtin expression', () => {
  for (const mutation of [
    'Function.prototype.bind = custom;',
    'const alias = Function.prototype; alias.call = custom;',
    'Object.defineProperty(Function.prototype, "bind", descriptor);'
  ]) {
    const text = `${mutation} var tag = Function.prototype.call.bind(Object.prototype.toString); tag([])`
    assert.equal(transform({ fileName: 'tags.js', text }), null)
  }
})

test('a typed-array construction as the borrowed receiver goes through Array.from, keeping Array typing', () => {
  const text = "Array.prototype.map.call(new Uint8Array(buffer), (x) => ('00' + x.toString(16)).slice(-2)).join('')"
  const actual = transform({ fileName: 'hex.ts', text })
  assert.equal(actual, "Array.from(new Uint8Array(buffer)).map((x) => ('00' + x.toString(16)).slice(-2)).join('')")
})

test('a plain-array construction as the borrowed receiver keeps the direct member call', () => {
  const text = 'Array.prototype.join.call(new Array(3), "-")'
  assert.equal(transform({ fileName: 'join.ts', text }), 'new Array(3).join("-")')
})

test('JavaScript borrowed own queries retain their algorithm across receiver overrides', () => {
  for (const member of ['hasOwnProperty', 'propertyIsEnumerable']) {
    const source = `var query = Function.prototype.call.bind(Object.prototype.${member});
      var owner = { kept: 1, ${member}() { throw new Error('own override entered') } };
      query(owner, 'kept')`
    const output = borrowedBuiltinCallBindSourceTransformWithProtocols({ fileName: 'own.js', text: source })
    assert.ok(output)
    assert.equal(output.protocolVersion, 1)
    assert.equal(runInNewContext(source), true)
    assert.equal(runInNewContext(output.text), true)
    assert.doesNotMatch(output.text, new RegExp(`owner\\.${member}\\(`))
    assert.doesNotMatch(output.text, / as \{\}/)
    assert.deepEqual(output.protocols, [
      { intrinsic: 'Object', member: member === 'hasOwnProperty' ? 'hasOwn' : 'getOwnPropertyDescriptor' },
      { intrinsic: 'Object', prototypeKeys: [member] },
      { intrinsic: 'Function', prototypeKeys: ['call', 'bind'] },
      { intrinsic: 'Object', callablePrototypeMember: member, ownKeys: ['call'] },
      { intrinsic: 'Function', callablePrototypeMember: 'call', ownKeys: ['bind'] }
    ])
  }
})

test('own-query replacement preserves each evaluated argument and its order', () => {
  const source = `var query = Function.prototype.call.bind(Object.prototype.hasOwnProperty);
    var effects = [];
    function receiver() { effects.push('receiver'); return { kept: 1 } }
    function key() { effects.push('key'); return 'kept' }
    function extra() { effects.push('extra'); return 7 }
    query(receiver(), key(), extra()); effects.join(',')`
  const output = borrowedBuiltinCallBindSourceTransformWithProtocols({ fileName: 'own.js', text: source })
  assert.ok(output)
  assert.equal(runInNewContext(output.text), 'receiver,key,extra')
})

test('shadowed or published borrowed own queries retain the original capture instead of neutralizing it', () => {
  for (const source of [
    'var Object = foreign; Object.prototype.hasOwnProperty.call(value, key)',
    'var Function = foreign; var query = Function.prototype.call.bind(Object.prototype.hasOwnProperty); query(value, key)',
    'var query = Function.prototype.call.bind(Object.prototype.hasOwnProperty); publish(query)',
    'var query = Function.prototype.call.bind(Object.prototype.hasOwnProperty); query(...values)',
    'var query = Function.prototype.call.bind(Object.prototype.hasOwnProperty); query()'
  ])
    assert.equal(borrowedBuiltinCallBindSourceTransformWithProtocols({ fileName: 'own.js', text: source }), null, source)
})

test('a private CommonJS Object.assign capture is canonicalized with a mandatory intrinsic receipt', () => {
  const source = `"use strict";
    var dependency = require("./dependency");
    function unused() {}
    var pending = null;
    var copy = Object.assign;
    exports.fill = function (options) { return copy({}, options); };`
  const output = capturedObjectAssignSourceTransform({ fileName: 'capture.js', text: source })
  assert.ok(output)
  assert.match(output.text, /var copy = \(\/\*@gea-assign-capture-0:initializer\*\/null\)/)
  assert.match(output.text, /return Object\.\/\*@gea-assign-capture-0:0\*\/assign\(\{\}, options\)/)
  assert.deepEqual(output.protocols, [
    { intrinsic: 'Object', member: 'assign', assignCapture: { marker: '@gea-assign-capture-0:', calls: 1 } }
  ])
  const marker = '@gea-assign-capture-0:'
  const linked = (text: string) => {
    const file = ts.createSourceFile('capture.js', text, ts.ScriptTarget.Latest, true)
    linkTransformedCapture(file, output.protocols[0]!)
    return transformedAssignmentCaptureOf(file, marker)
  }
  assert.equal(linked(`/* earlier edits shift the capture */\n${output.text}`)?.calls.length, 1)
  assert.equal(linked(output.text.replace(`/*${marker}0*/`, '')), undefined)
  assert.equal(linked(output.text + `\nObject./*${marker}0*/assign({}, {});`), undefined)
  const mixed = capturedObjectAssignSourceTransform({
    fileName: 'capture.js',
    text: source.replace('exports.fill', 'exports.patch = function (target, methods) { return copy(target, methods); }; exports.fill')
  })
  assert.ok(mixed)
  assert.match(mixed.text, /var copy = \(\/\*@gea-assign-capture-0:initializer\*\/Object\.assign\)/)
  assert.match(mixed.text, /return copy\(target, methods\)/)
  assert.match(mixed.text, /return Object\.\/\*@gea-assign-capture-0:0\*\/assign\(\{\}, options\)/)
  for (const modified of [
    source.replace('exports.fill', 'globalThis.fill').replace('var dependency = require("./dependency");', ''),
    source.replace('exports.fill', 'exports.copy = copy; exports.fill'),
    source.replace('exports.fill', 'copy += 1; exports.fill'),
    source.replace('copy({}, options)', 'copy(dependency.prototype, options)'),
    source.replace('function unused() {}', 'function unused() { return copy({}, {}); }'),
    source.replace('return copy', 'return (function Object() { return copy({}, options); })() || copy'),
    source.replace('return copy', 'eval("copy"); return copy')
  ]) {
    assert.equal(capturedObjectAssignSourceTransform({ fileName: 'capture.js', text: modified }), null, modified)
  }
})

test('captured Object.assign feeds native Map storage and refuses a revoked capture', () => {
  const entry = resolve('test/captured-object-assign.js')
  const run = (mutation: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: resolve('test/runtime/sloppy-null-field-writer.tsconfig.json'),
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `export {};
           var copy = Object.assign;
           ${mutation}
           const map = new Map();
           function store(href, options) { href = copy({ href }, options); map.set("key", href); }
           store("url", { priority: "high" });
           console.log(map.get("key")?.href);`
        ]
      ])
    })
  const intact = run('')
  assert.ok(intact.source, JSON.stringify([...intact.diagnostics.diagnostics, ...intact.refusals]))
  assert.match(intact.source, /gea::Map<std::string, gea_union_/)
  const mutated = run('Object.assign = () => ({ href: "replaced" });')
  assert.equal(mutated.source, null)
  assert.ok(mutated.refusals.some((row) => row.key === 'call-abi:native-own-assignment'))
})

test('Object.assign source replay keeps independent capture and prototype edits', () => {
  const entry = resolve('test/captured-object-assign.js')
  const source = `
    export {};
    var copy = Object.assign;
    function factory() {
      function Item(value) { this.value = value; }
      copy(Item.prototype, { read: function () { return this.value; } });
      return Item;
    }
    const ItemType = factory();
    console.log(new ItemType(3).read(), copy({}, { marker: 1 }));
  `
  const prepare = (keepCapture: boolean) =>
    createProgram({
      rootFileNames: [entry],
      projectFileName: null,
      options: { target: ts.ScriptTarget.ES2022, allowJs: true, types: [] },
      sourceOverlay: new Map([[entry, source]]),
      sourceTransforms: [capturedObjectAssignSourceTransform, prototypeAssignReceiverSourceTransform],
      acceptSourceTransform: (_file, protocols) => protocols.every((protocol) => 'assignCapture' in protocol === keepCapture)
    }).program.getSourceFile(entry)!.text
  const capture = prepare(true)
  assert.match(capture, /Object\.\/\*@gea-assign-capture-0:0\*\/assign\(\{\}, \{ marker: 1 \}\)/)
  assert.match(capture, /copy\(Item\.prototype, \{ read: function/)
  assert.doesNotMatch(capture, /@gea-inferred-prototype-receiver/)
  const prototype = prepare(false)
  assert.match(prototype, /copy\(\{\}, \{ marker: 1 \}\)/)
  assert.match(prototype, /@gea-inferred-prototype-receiver/)
  assert.doesNotMatch(prototype, /@gea-assign-capture-/)
})

test('the final compiler ledger discharges replacement and original captured own-query protocols', () => {
  const entry = resolve('test/runtime/borrowed-own-query-protocol.runtime.js')
  const source = `var query = Function.prototype.call.bind(Object.prototype.hasOwnProperty);
    var owner = { kept: 1, hasOwnProperty() { return false } };
    console.log(query(owner, 'kept'))`
  const compileSource = (prefix: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: resolve('test/runtime/tsconfig.json'),
      closedScriptScope: true,
      sourceOverlay: new Map([[entry, `// @ts-nocheck\n${prefix}\n${source}`]])
    })
  const intact = compileSource('')
  assert.notEqual(intact.source, null, JSON.stringify(intact.refusals))
  for (const mutation of [
    'Object.hasOwn = () => false',
    'Object.prototype.hasOwnProperty = () => false',
    'Function.prototype.call = () => false',
    'Function.prototype.bind = () => () => false',
    'const alias = Object.prototype; alias.hasOwnProperty = () => false',
    'Function.prototype.call.bind = () => () => false',
    'Object.prototype.hasOwnProperty.call = () => false'
  ]) {
    const result = compileSource(mutation)
    assert.equal(result.source, null, mutation)
    assert.equal(
      result.diagnostics.diagnostics.some((one) => one.id.startsWith('intrinsic-protocol/')),
      true,
      `${mutation}: removed source reads remain mandatory final-ledger obligations`
    )
  }
})

test('a private scheduler continuation binds natively through an unrelated open property write', () => {
  const entry = resolve('test/runtime/borrowed-own-query-protocol.runtime.js')
  const run = (mutation: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: resolve('test/runtime/tsconfig.json'),
      includeIr: true,
      statedModuleSet: true,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          function schedule(priority, callback) {
            const task = { priority, callback };
            const again = task.callback(false);
            if (typeof again === 'function') task.callback = again;
            return task;
          }
          /** @param {{count:number,callbackNode:any}} root */
          function start(root) { root.callbackNode = schedule(1, work.bind(null, root)); }
          /** @param {{count:number,callbackNode:any}} root @param {boolean} didTimeout */
          function work(root, didTimeout) {
            const original = root.callbackNode;
            root.count++;
            return null != root.callbackNode && root.callbackNode === original ? work.bind(null, root) : null;
          }
          const unrelated = JSON.parse('{}');
          unrelated[JSON.parse('"hidden"')] = 7;
          ${mutation}
          const root = {count:0, callbackNode:null};
          start(root);
          console.log(root.count);`
        ]
      ])
    })
  const intact = run('')
  assert.ok(intact.source, JSON.stringify(intact.refusals))
  const bindings = (intact.irBodies ?? [])
    .flatMap((body) => [...body.blocks.values()].flatMap((block) => block.operations))
    .filter((operation) => operation.kind === 'bind-callable')
  assert.equal(bindings.length, 2)
  for (const binding of bindings) {
    assert.ok(binding.sourceFunctionId)
    assert.equal(binding.builtinShadowGuard, undefined)
    assert.equal(binding.bound[0]?.representation.kind, 'record')
    assert.equal(binding.sourceAbi.parameters[0]?.value.kind, 'record')
  }
  const receipts = (compiled: ReturnType<typeof run>) =>
    [...compiled.graph.operations.values()].filter((operation) => operation.family === 'property' && operation.ordinaryDirectBindTarget)
  assert.equal(receipts(intact).length, 2)
  for (const mutation of [
    'work.bind = () => () => null;',
    'Reflect.set(work, "bind", () => () => null);',
    'Function.prototype.bind = () => () => null;'
  ])
    assert.equal(receipts(run(mutation)).length, 0, mutation)
})

test('a private own-key capture preserves startup and method identity proofs', () => {
  const entry = resolve('test/runtime/borrowed-own-query-protocol.runtime.js')
  const capture = 'var owned = Object.prototype.hasOwnProperty;'
  const check = "function check(o) { return owned.call(o, 'kept'); }"
  const consume = 'console.log(check({ kept: 1, hasOwnProperty() { return false; } }));'
  const run = (source: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: resolve('test/runtime/tsconfig.json'),
      statedModuleSet: true,
      sourceOverlay: new Map([[entry, `// @ts-nocheck\nexport {};\n${source}`]])
    })

  const intact = run(`${capture}${check}${consume}`)
  assert.ok(intact.source, JSON.stringify(intact.refusals))
  assert.doesNotMatch(intact.source, /ObjectConstructor::hasOwn\(/)
  const optional = run(`${capture}
    const owner = Math.random() > 0.5 ? { present: true } : null;
    try { console.log(owned.call(owner, 'missing')); } catch (error) { console.log('caught'); }`)
  assert.ok(optional.source, JSON.stringify(optional.refusals))
  // Borrow the typed receiver after converting the key. A missing receiver
  // must throw before the presence probe, which must exclude inherited keys.
  const probes = optional.source.match(/const auto gea_own_key = .*?; \}\)\(\)/g) ?? []
  assert.equal(probes.length, 1)
  assert.equal(
    probes[0]!.replace(/gea_global_decl_f\d+_\d+/, 'owner'),
    'const auto gea_own_key = gea::literalPropertyKey<"missing">(); const auto& gea_own_receiver = owner; ' +
      'if (!gea_own_receiver) return gea::host::throwGetPropertyOfNullish<bool>(gea_own_receiver.isUndefined() ? "undefined" : "null"); ' +
      'return gea::nativeDynamicHas(gea_own_receiver, gea_own_key, /* includeExpandoPrototype */ false); })()'
  )
  for (const source of [
    `${consume}${capture}${check}`,
    `${capture}${check}${consume} console.log(owned);`,
    `Object.prototype.hasOwnProperty = () => false; ${capture}${check}${consume}`,
    `${capture} owned.call = () => false; ${check}${consume}`
  ]) {
    assert.equal(run(source).source, null, source)
  }
})
