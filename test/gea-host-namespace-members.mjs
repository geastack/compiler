import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '../dist/compiler.js'
import { adoptGeaPackage } from '../dist/plugins/gea/host.js'
import { geaPlugin } from '../dist/plugins/gea/plugin.js'
import { loadCliPlugins } from '../dist/plugins/load.js'
import { noPluginCapabilities } from '../dist/plugins/model.js'
import { geaHostMembers } from '../dist/plugins/gea/members.js'
import { hostUnionGetterOf } from '../dist/ir/host-template-conversions.js'
import { optionalOf } from '../dist/representation/optional.js'
import { sharedNativeHostMethodOf } from '../dist/projection/callee.js'
import { reusedNumericLoopBindingSourceTransform } from '../dist/semantics/reused-numeric-loop-binding-source-transform.js'

const root = resolve(import.meta.dirname, '..')
const fixture = resolve(root, 'test/fixtures/gea-host-namespace-members')
adoptGeaPackage(resolve(root, '../core/packages/geatsc-plugin-gea/dist/index.js'))

test('native emitter preserves tagged numeric, membership and nullable invocation carriers', () => {
  const core = resolve(root, '../core/packages/core')
  const entry = resolve(fixture, 'native-operators.js')
  const run = (body) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        ${body}`
        ]
      ])
    })
  const cases = [
    [
      'function invert(x){return ~x} console.log(invert(Math.random()>0.5 ? 2 : undefined),invert(null));',
      /bitwiseNot.+toNumberUndefined.+toNumberNull/
    ],
    [
      `const native = document.createElement('div').style;
        let style = {};
        if (Math.random() > 0.1) style = native;
        function supports(name) { return name in style; }
        console.log(supports(Math.random() > 0.5 ? 'color' : 'notAStyle'));`,
      /nativeDynamicHasProperty.+\.hasNamedProperty/
    ],
    [
      `function key() { return { label: 'discarded' }; }
        try { console.log(key() in null); } catch (error) { console.log('caught'); }`,
      / = gea_body_fn_decl_\w+\(\);\n[^\n]*\(void\)\(v\d+\), \(void\)\(\(nullptr\)\), gea::host::throwInPropertyNonObject\(\), false/
    ],
    [
      `const fn = Math.random() > .5 ? (value) => value + 1 : Math.random() > .5 ? null : undefined;
        let n = 0;
        try { console.log(fn(++n)); } catch (error) { console.log(n); }`,
      /gea_union_callee.+throwNullishInvocation.+undefined.+throwNullishInvocation.+null.+\.call\(/
    ],
    [
      `let count = 0;
        function Both() { count++; }
        new Both();
        const selected = Math.random() > .5 ? Both : Math.random() > .5 ? null : undefined;
        try { selected(); } catch (error) { console.log('caught'); }
        console.log(count);`,
      /gea_union_callee.+throwNullishInvocation.+\.call\(/
    ],
    [
      `class Item { constructor(mark) { this.mark = mark; } }
        const selected = Math.random() > .5 ? Item : undefined;
        let n = 0;
        try { const made = new selected(++n); console.log(made.mark); } catch (error) { console.log(n); }`,
      /gea_optional_constructor.+throwNullishInvocation.+undefined.+constructor.+\.construct\(/
    ]
  ]
  for (const [body, implementation] of cases) {
    const result = run(body)
    assert.ok(result.certificate, JSON.stringify(result.refusals))
    assert.deepEqual(result.emissionRefusals, [])
    assert.match(result.source, implementation)
  }
})

test('native singleton membership permits only ordered later prototype mutations', () => {
  const core = resolve(root, '../core/packages/core')
  const entry = resolve(fixture, 'native-operators.js')
  const run = (body) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([[entry, `// @ts-nocheck\nexport {};\n${body}`]])
    })
  const observation = 'const observed = "CompositionEvent" in window;'
  const mutation = 'Object.prototype.CompositionEvent = 1;'
  const ordered = run(`${observation} ${mutation} console.log(observed);`)
  assert.ok(ordered.certificate)
  assert.ok(ordered.refusals.every((refusal) => !refusal.key.startsWith('runtime-helper:computation:in:')))
  const early = run(`${mutation} ${observation} console.log(observed);`)
  assert.equal(early.source, null)
  assert.ok(early.refusals.some(({ key }) => key === 'host-invocation:Object.prototype.CompositionEvent.write'))
  const accessor = run(
    `Object.defineProperty(Object.prototype, 'CompositionEvent', { get() { return 1 } }); ${observation} console.log(observed);`
  )
  assert.equal(accessor.source, null)
  assert.ok(accessor.refusals.some(({ key }) => key === 'call-abi:object-value-conversions'))
  const receiverWrite = run(`window.CompositionEvent = 1; ${observation} console.log(observed);`)
  assert.equal(receiverWrite.source, null)
  assert.ok(receiverWrite.refusals.some(({ key }) => key === 'host-invocation:window.CompositionEvent'))
})

test('Document tag collections emit typed live indexed reads', () => {
  const core = resolve(root, '../core/packages/core')
  const entry = resolve(fixture, 'native-operators.js')
  const run = (reads) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const collection = document.getElementsByTagName('input');
        ${reads}`
        ]
      ])
    })
  const result = run(`
        const first = collection[0];
        if (first !== undefined) console.log(first.getAttribute('id'));
        for (let i = 0; i < collection.length; i++) {
          const element = collection[i];
          if (element !== undefined) console.log(element.getAttribute('id'));
        }
        const signed = collection[-1];
        if (signed !== undefined) console.log(signed.getAttribute('id'));
        const other = collection[Math.random() > 0.5 ? 0 : -1];
        if (other !== undefined) console.log(other.getAttribute('id'));
  `)
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source, /Document::instance\(\)\.getElementsByTagName/)
  assert.match(result.source, /gea::Optional<gea::embedded::ui::NodeHandle>.*\.indexed\(0u\)/)
  assert.equal([...result.source.matchAll(/numericArrayIndex\(gea_native_index\).*\.namedItem\(gea_numeric_key\.text\(\)\)/g)].length, 3)
  const arbitrary = run('const key = String(Math.random()); console.log(collection[key]);')
  assert.equal(arbitrary.source, null)
  assert.ok(arbitrary.emissionRefusals.some((refusal) => refusal.key === 'property-access:native-handle:get:true'))
})

test('standalone ambient method checks require native production and intact methods', () => {
  const entry = resolve(root, 'test/fixtures/host-document.ts')
  const fixtureSource = readFileSync(entry, 'utf8')
  const run = (origin, effect = '') =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      closedScriptScope: true,
      sourceOverlay: new Map([
        [entry, fixtureSource.replace('const host = document.createElement(tag)', `const host = ${origin}; ${effect}`)]
      ])
    })
  const direct = "document.createElement('main')"
  const valid = run(direct)
  assert.ok(valid.certificate, JSON.stringify(valid.refusals))
  assert.match(valid.source, /nodeType[^]*domSetAttribute/)
  const admitted = (result) => [...result.graph.operations.values()].filter((op) => op.nativeConditionalHostMethod).length
  assert.equal(admitted(valid), 2)
  assert.equal(admitted(run(direct, 'host.setAttribute = () => {};')), 0)
  assert.equal(admitted(run('({} as Element)')), 1)
})

test('an element held where flow cannot trace its producer keeps a native presence-checked host call', () => {
  const entry = resolve(root, 'test/fixtures/host-document.ts')
  const run = (extra) =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      closedScriptScope: true,
      sourceOverlay: new Map([[entry, readFileSync(entry, 'utf8') + extra]])
    })
  // A JSX ref lands in a field, gets copied into a module binding, and is
  // narrowed before the call: no host producer is visible to the read.
  const held = run(`
    class Panel { input: Element | null = null }
    const panel = new Panel()
    let held: Element | null = null
    export function adopt(): void { held = panel.input }
    export function clear(): void {
      const el = held
      if (el === null) return
      el.setAttribute('value', '')
      el.removeAttribute('hidden')
    }
    panel.input = document.querySelector('input')
    adopt()
    clear()
  `)
  assert.ok(held.certificate, JSON.stringify(held.refusals))
  assert.deepEqual(held.emissionRefusals, [])
  const clear = held.source.slice(held.source.indexOf('"value"') - 2000, held.source.indexOf('"hidden"') + 600)
  assert.match(clear, /nodeType\) == 1[^]*"value"[^]*Value is not callable[^]*domSetAttribute/)
  assert.match(clear, /nodeType\) == 1[^]*"hidden"[^]*Value is not callable[^]*domRemoveAttribute/)
  assert.doesNotMatch(clear, /gea::Value/)
  // A detached method value still needs a real function and stays refused.
  const detached = run(`
    let held: Element | null = document.querySelector('input')
    export function clear(): void { const el = held; if (el === null) return; const set = el.setAttribute; set('value', '') }
    clear()
  `)
  assert.ok(detached.emissionRefusals.some((refusal) => refusal.key === 'host-invocation:Element.setAttribute:value'))
})

test('a conditionally present host method keeps the original receiver and evaluates arguments before a missing call', () => {
  const core = resolve(root, '../core/packages/core')
  const entry = resolve(fixture, 'native-operators.js')
  const run = (invoke, mutation = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        let called = 0;
        function nextName() { ++called; return 'hidden'; }
        function nextValue() {
          ++called;
          return { toString() { ++called; return 'updated'; } };
        }
        function erase(node) { ${invoke} }
        const selected = document.createElement('div');
        selected.setAttribute('hidden', 'yes');
        ${mutation}
        erase(selected);
        try { erase(document.createTextNode('sample')); } catch (error) { console.log('text', called); }
        try { erase(document.createComment('note')); } catch (error) { console.log('comment', called); }
        try { erase(null); } catch (error) { console.log('null', called); }
      `
        ]
      ])
    })
  const direct = 'node.removeAttribute(nextName());'
  const result = run(direct)
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(
    result.source,
    /throwGetPropertyOfNullish[^\n]*\n[^]*nodeType\) == 1[^]*gea_conditional_method_arg0[^]*Value is not callable[^]*domRemoveAttribute/
  )
  const admitsConditionalGet = (result) =>
    [...result.graph.operations.values()].some((one) => one.family === 'property' && one.nativeConditionalHostMethod)
  assert.equal(admitsConditionalGet(result), true)
  const typed = run(direct, "selected.removeAttribute('aria-label');")
  assert.ok(typed.certificate, JSON.stringify(typed.refusals))
  assert.deepEqual(typed.emissionRefusals, [])
  assert.equal(admitsConditionalGet(run('const detached = node.removeAttribute; detached(nextName());')), false)
  assert.equal(admitsConditionalGet(run(direct, "selected.removeAttribute = () => console.log('override');")), false)
  const remove = run('node.removeAttribute(nextValue());')
  assert.ok(remove.certificate, JSON.stringify(remove.refusals))
  assert.deepEqual(remove.emissionRefusals, [])
  assert.match(
    remove.source,
    /gea_conditional_method_arg0[^\n]+Value is not callable[^\n]+gea_conditional_method_string0[^\n]+toString\)\.call\(\)[^\n]+domRemoveAttribute/
  )
  const set = run('node.setAttribute(nextName(), nextValue());')
  assert.ok(set.certificate, JSON.stringify(set.refusals))
  assert.deepEqual(set.emissionRefusals, [])
  assert.match(
    set.source,
    /gea_conditional_method_arg0[^\n]+gea_conditional_method_arg1[^\n]+Value is not callable[^\n]+gea_conditional_method_string0[^\n]+gea_conditional_method_string1[^\n]+toString\)\.call\(\)[^\n]+domSetAttribute/
  )
})

test('a guarded native parameter relay excludes null while retaining undefined', () => {
  const entry = resolve(fixture, 'native-parameter-relay.js')
  const run = (store = '') =>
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
        function Fiber(tag) { this.tag = tag; this.updateQueue = {stamp: tag}; this.lanes = 1; }
        function bailout(current, work) { work.updateQueue = current.updateQueue; current.lanes = 0; }
        function forward(current, work, need) {
          if (null !== current && !need) {
            ${store}
            return (bailout(current, work), work.updateQueue.stamp);
          }
          return -1;
        }
        const live = new Fiber(1);
        const pending = {alternate: null};
        console.log(forward(pending.alternate, live, JSON.parse('false')));
        try { console.log(forward(undefined, live, false)); } catch (error) { console.log('caught undefined'); }
        console.log(forward(live, live, false));`
        ]
      ])
    })
  const selections = (result) =>
    (result.irBodies ?? [])
      .filter((body) => body.functionName === 'forward')
      .flatMap((body) =>
        [...body.blocks.values()].flatMap((block) =>
          block.operations.filter(
            (operation) =>
              operation.kind === 'convert' &&
              operation.source.representation.kind === 'tagged-union' &&
              operation.source.representation.arms.some((arm) => arm.value.kind === 'null') &&
              operation.result.representation.kind === 'optional' &&
              operation.result.representation.absence === 'undefined' &&
              operation.result.representation.payload.kind === 'native-record-ref'
          )
        )
      )
  const plain = run()
  assert.ok(plain.certificate, JSON.stringify(plain.refusals))
  assert.deepEqual(plain.emissionRefusals, [])
  assert.equal(selections(plain).length, 1)
  assert.equal(selections(run('current = null;')).length, 0)
})

test('a zero-based loop over a closed empty array retains the length Get', () => {
  const entry = resolve(fixture, 'empty-array-loop.js')
  const run = (seed, update = 'index++', write = '') =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        function visit(index, items) {
          for (index = 0; index < items.length; ${update}) console.log(items[index]);
        }
        const empty = [];
        ${write}
        visit({}, empty);
        try { visit({}, ${seed}); } catch (error) { console.log('caught'); }`
        ]
      ])
    })
  const comparisons = (result) => [...result.graph.operations.values()].filter((op) => op.family === 'computation' && op.operator === '<')
  const empty = run('null')
  assert.ok(empty.certificate, JSON.stringify(empty.refusals))
  assert.deepEqual(empty.emissionRefusals, [])
  assert.equal(comparisons(empty).length, 0)
  assert.match(empty.source, /throwGetPropertyOfNullish/)
  assert.match(empty.source, /->length\(\)/)
  assert.equal(comparisons(run('[7]')).length, 1)
  assert.equal(comparisons(run('null', 'index--')).length, 1)
  assert.equal(comparisons(run('null', 'index++', 'empty.length = 1;')).length, 1)
})

test('native array indexOf compares a dynamic search without coercing it', () => {
  const entry = resolve(fixture, 'native-index-search.js')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
        export {};
        const codes = [9, 13, 27];
        let count = 0;
        function search() { count++; return JSON.parse('13'); }
        console.log(codes.indexOf(search()), count);
        console.log(codes.indexOf(JSON.parse('"13"')));
        console.log(codes.indexOf(JSON.parse('13'), 2));`
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  assert.equal(result.source.match(/gea::strictEqualNumber\(gea_search, gea_element\)/g)?.length, 3)
  assert.match(result.source, /if \(!gea_array->present\(gea_index\)\) continue;/)
  assert.doesNotMatch(result.source, /dynamicToNumber\(gea_search\)|box\([^\n]*gea_element/)
})

test('a shared DOM getter carrier retains its declared result protocol', () => {
  const native = 'gea::embedded::ui::NodeHandle'
  const handle = (protocol, referenceIdentity = true) => ({
    kind: 'native-handle',
    protocol,
    version: 1,
    native,
    referenceIdentity,
    bases: [],
    call: null,
    construct: null
  })
  const hosts = { members: geaHostMembers() }
  const element = handle('Element')
  const node = handle('Node')
  assert.equal(optionalOf(node, 'null'), node)
  for (const key of ['firstChild', 'nextSibling', 'previousSibling', 'parentNode']) {
    assert.deepEqual(hostUnionGetterOf(hosts, element, key, node)?.result, node)
    assert.equal(hostUnionGetterOf(hosts, element, key, element), null, key)
    assert.equal(hostUnionGetterOf(hosts, element, key, handle('Node', false)), null, key)
  }
  for (const nullable of [node, optionalOf(node, 'undefined')]) {
    assert.deepEqual(sharedNativeHostMethodOf(nullable, 'removeChild', hosts.members), {
      protocol: native,
      member: 'removeChild',
      sharedNativeReceiver: true
    })
  }
  const nested = {
    kind: 'tagged-union',
    arms: [optionalOf(node, 'undefined'), element, { kind: 'null' }].map((value, index) => ({
      tag: String(index),
      semanticType: `nested-host-${index}`,
      value,
      runtimeDiscriminator: { kind: 'carrier' }
    }))
  }
  assert.equal(sharedNativeHostMethodOf(nested, 'removeChild', hosts.members)?.protocol, native)
  assert.equal(
    sharedNativeHostMethodOf(
      optionalOf({ kind: 'dynamic', reason: 'declared-any-never-narrowed' }, 'undefined'),
      'removeChild',
      hosts.members
    ),
    null
  )
})

test('a writable host scalar uses its native setter through an optional receiver union', () => {
  const entry = resolve(fixture, 'native-optional-scroll.ts')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    statedModuleSet: true,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      import type {Node as NativeNode, ButtonElement} from '${resolve(core, 'index.d.ts')}';
      const button = document.createElement('button'); const child = document.body.firstChild;
      function scroll(node: NativeNode | ButtonElement | undefined) { node.scrollLeft = 1; }
      scroll(Math.random() > 0.1 ? button : Math.random() > 0.4 ? child ?? undefined : undefined);
    `
      ]
    ])
  })
  assert.ok(result.source, JSON.stringify(result.refusals))
  const body = result.irBodies.find(({ functionName }) => functionName === 'scroll')
  const write = [...body.blocks.values()].flatMap(({ operations }) => operations).find(({ kind }) => kind === 'set')
  const receiver = write.receiver.representation
  assert.equal(receiver.kind, 'optional')
  assert.equal(receiver.payload.kind, 'tagged-union')
  assert.match(result.source, /Tree::instance\(\).setScrollLeft/)
  assert.ok(/\.has_value\(\)\) gea::host::throwGetPropertyOfNullish<void>\(\)/.test(result.source))
})

test('a fixed native scalar getter keeps stored scroll snapshots numeric', () => {
  const entry = resolve(fixture, 'native-scroll-snapshot.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    includeIr: true,
    statedModuleSet: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      function restore(focused) {
        let snapshots = [];
        for (let cursor = focused; (cursor = cursor.parentNode);) {
          if (1 === cursor.nodeType) snapshots.push({ element: cursor, left: cursor.scrollLeft, top: cursor.scrollTop });
        }
        for (let i = 0; i < snapshots.length; i++) {
          var info = snapshots[i];
          info.element.scrollLeft = info.left;
          info.element.scrollTop = info.top;
        }
      }
      restore(document.createElement('button'));
    `
      ]
    ])
  })
  assert.ok(result.source, JSON.stringify(result.refusals))
  const body = result.irBodies.find(({ functionName }) => functionName === 'restore')
  const writes = [...body.blocks.values()].flatMap(({ operations }) => operations).filter(({ kind }) => kind === 'set')
  assert.equal(writes.length, 2)
  assert.ok(writes.every(({ value }) => value.representation.kind === 'scalar' && value.representation.domain === 'number'))
})

test('a reused host getter receiver retains the scalar result and primitive absence', () => {
  const core = resolve(root, '../core/packages/core')
  const entry = resolve(fixture, 'native-scalar-get.js')
  const run = (before = '', anchor = false) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `export {};
      ${before}
      function read(win) {
        var choice = win.getSelection && win.getSelection();
        if (choice && 0 !== choice.rangeCount) {
          ${anchor ? 'console.log(choice.anchorNode === null);' : 'choice = choice.focusOffset; console.log(choice);'}
        }
      }
      read(window);`
        ]
      ])
    })
  const getterCarrier = (result, key) => {
    const operation = [...result.graph.operations.values()].find(
      (operation) =>
        operation.family === 'property' && result.textOfNode(String(operation.id).split('|').slice(1, -2).join('|')) === `choice.${key}`
    )
    return operation && result.representations.plan.selected.get(operation.results[0].id)
  }
  const ordinary = run()
  assert.deepEqual(getterCarrier(ordinary, 'rangeCount'), {
    kind: 'optional',
    payload: { kind: 'scalar', domain: 'number' },
    absence: 'undefined'
  })
  assert.ok(ordinary.source, JSON.stringify(ordinary.refusals))
  assert.match(ordinary.source, /\.rangeCount\(\)/)
  const changed = run('Boolean.prototype.rangeCount = "foreign";')
  assert.notDeepEqual(getterCarrier(changed, 'rangeCount'), getterCarrier(ordinary, 'rangeCount'))
  const anchor = run('', true)
  assert.ok(anchor.source, JSON.stringify(anchor.refusals))
  assert.match(anchor.source, /\.state\(\)\.anchorNode/)
  assert.ok(getterCarrier(anchor, 'anchorNode')?.arms?.some(({ value }) => value.kind === 'native-handle' && value.protocol === 'Node'))
})

test('an immutable snapshot of an erased native getter keeps owner identity', () => {
  const entry = resolve(fixture, 'native-operators.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    statedModuleSet: true,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      function compare(expected) {
        var owner = (expected.ownerDocument && expected.ownerDocument.defaultView) || window;
        var selection = owner.getSelection && owner.getSelection();
        if (!selection || !selection.rangeCount) return false;
        const snapshot = selection.anchorNode;
        if (selection.focusOffset < 0) return false;
        return snapshot === expected;
      }
      console.log(compare(document.createTextNode('test')));
    `
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  const compare = result.irBodies.find(({ functionName }) => functionName === 'compare')
  const equality = [...compare.blocks.values()]
    .flatMap(({ operations }) => operations)
    .find((operation) => operation.kind === 'compute' && operation.operator === '===')
  assert.deepEqual(
    equality.operands.map(({ representation }) => [representation.kind, representation.protocol]),
    [
      ['native-handle', 'Node'],
      ['native-handle', 'Node']
    ]
  )
})

test('erased selection getters stay native in an own data snapshot', () => {
  const core = resolve(root, '../core/packages/core')
  const entry = resolve(fixture, 'native-operators.js')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    statedModuleSet: true,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
        export {};
        function snapshot(expected) {
          var owner = (expected.ownerDocument && expected.ownerDocument.defaultView) || window;
          var state = expected;
          ((state = owner.getSelection()), (state = {
            anchorNode: state.anchorNode, focusNode: state.focusNode,
            anchorOffset: state.anchorOffset, focusOffset: state.focusOffset
          }));
          console.log(state.anchorNode === state.focusNode, state.anchorOffset === state.focusOffset);
        }
        snapshot(document.createTextNode('test'));
        `
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  const snapshot = result.irBodies.find(({ functionName }) => functionName === 'snapshot')
  const operations = [...snapshot.blocks.values()].flatMap(({ operations }) => operations)
  const reads = operations.filter(({ kind }) => kind === 'get')
  const getters = reads.filter(({ receiver }) => receiver.representation.native === 'gea::host::SelectionFacade')
  assert.equal(getters.length, 4)
  const domains = getters.map(({ result }) => result.representation.protocol ?? result.representation.domain)
  assert.deepEqual(domains, ['Node', 'Node', 'number', 'number'])
  assert.deepEqual(result.source.match(/gea::Value (?:anchor|focus)(?:Node|Offset);/g), null)
})

test('native listener payload retains its event carrier through private lexical relays', () => {
  const core = resolve(root, '../core/packages/core')
  const entry = resolve(fixture, 'native-operators.js')
  const run = (extra = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const owner = document.createElement('button');
        function nativeTarget(event) {
          event = event.target || event.srcElement || window;
          return 3 === event.nodeType ? event.parentNode : event;
        }
        function inspect(target) { return target === owner; }
        function relay(event) {
          event = nativeTarget(event);
          return inspect(event);
        }
        function listener(name, event) { console.log(name, event.target === owner, relay(event)); }
        owner.addEventListener('click', listener.bind(null, 'click'));
        ${extra}
        `
        ]
      ])
    })
  const result = run()
  assert.ok(result.certificate, JSON.stringify([result.refusals, result.diagnostics]))
  assert.deepEqual(result.emissionRefusals, [])
  const body = (program, name) => program.irBodies.find(({ functionName }) => functionName === name)
  const eventCarrier = (program, name) => body(program, name)?.abi.parameters[0]?.value.native
  for (const name of ['relay', 'nativeTarget']) assert.equal(eventCarrier(result, name), 'gea::framework::events::PointerEvent')
  assert.notEqual(body(result, 'inspect').abi.parameters[0].value.kind, 'dynamic')
  const operations = (name) => [...body(result, name).blocks.values()].flatMap(({ operations }) => operations)
  for (const name of ['listener', 'nativeTarget']) {
    const target = operations(name).find((operation) => {
      if (operation.kind !== 'get') return false
      const owner = result.graph.operations.get(result.graph.results.get(operation.lineage))
      return (
        owner?.family === 'property' &&
        owner.operands.some(({ role, source }) => role === 'key' && source.kind === 'constant' && source.text === 'target')
      )
    })
    const carrier = target?.result.representation
    assert.equal(carrier?.kind === 'optional' ? carrier.payload.native : carrier?.native, 'gea::embedded::ui::NodeHandle', name)
  }
  const fallback = operations('nativeTarget').filter(({ kind, lineage }) => kind === 'phi' && lineage.includes('|BinaryExpression|'))
  assert.equal(fallback.length, 2)
  assert.ok(fallback.every(({ result }) => result.representation.kind !== 'dynamic'))
  assert.match(result.source, /\(\(gea_arg_0\)\.target\)/)
  assert.doesNotMatch(result.source, /literalPropertyGet<"target">/)
  const mixed = run('console.log(relay({target: owner}));')
  const eventInputs = [...mixed.graph.operations.values()].filter(
    (operation) =>
      operation.family === 'binding' &&
      operation.parameterInitialization &&
      mixed.textOfNode(operation.id.split('|').slice(1, 5).join('|')) === 'event'
  )
  assert.equal(eventInputs.length, 3)
  assert.equal(
    eventInputs.filter(
      ({ results }) => mixed.representations.plan.selected.get(results[0].id)?.native === 'gea::framework::events::PointerEvent'
    ).length,
    1
  )
})

test('a protected listener call preserves the native listener record and callable', () => {
  const core = resolve(root, '../core/packages/core')
  const entry = resolve(fixture, 'native-operators.js')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    statedModuleSet: true,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
        export {};
        function dispatch(queue) {
          for (var j = 0; j < queue.length; j++) {
            var group = queue[j], event = group.event;
            group = group.listeners;
            var previous = void 0;
            for (var i = 0; i < group.length; i++) {
              var row = group[i], instance = row.instance, currentTarget = row.currentTarget;
              row = row.listener;
              if (instance !== previous && event.isPropagationStopped()) break;
              previous = row;
              event.currentTarget = currentTarget;
              try { previous(event); } catch (error) { console.log('caught'); }
              event.currentTarget = null;
              previous = instance;
            }
          }
        }
        const target = document.createElement('button');
        function listener(event) { console.log(event.currentTarget === target); }
        dispatch([{ listeners: [{ instance: { tag: 5 }, currentTarget: target, listener }],
          event: { currentTarget: null, isPropagationStopped() { return false; } } }]);
        `
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  const dispatch = result.irBodies.find(({ functionName }) => functionName === 'dispatch')
  const operations = [...dispatch.blocks.values()].flatMap(({ operations }) => operations)
  assert.ok(operations.some(({ kind, callee }) => kind === 'call' && callee.representation.kind === 'function-value-dispatch'))
  assert.match(result.source, /= \w+->listeners;/)
  assert.match(result.source, /= \w+->listener;/)
  assert.doesNotMatch(result.source, /throwNullishInvocation/)
})

test('a computed native sidecar record retains its carrier across a callable return', () => {
  const core = resolve(root, '../core/packages/core')
  const entry = resolve(fixture, 'native-operators.js')
  const run = (extra = '', reuse = false) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
      export {};
      const key = 'privateRecord' + Math.random();
      ${reuse ? "const alternate = 'fallbackRecord' + Math.random();" : ''}
      function store(owner, record) { owner[key] = record; ${reuse ? 'owner[alternate] = record;' : ''} }
      function load(owner) {
        ${reuse ? 'if ((owner = owner[key] || owner[alternate])) { const tag = owner.kindCode; if (tag === 3) return owner; } return null;' : 'return owner[key] || null;'}
      }
      function consume(owner) {
        var cursor = load(owner);
        if (cursor !== null) {
          console.log(cursor.kindCode);
          cursor = cursor.next;
          console.log(cursor.value);
        }
        cursor = document.createElement('span');
        console.log(cursor.nodeName);
      }
      const owner = document.createElement('div');
      store(owner, { kindCode: 3, next: { value: 7 } });
      ${extra}
      consume(owner);
    `
        ]
      ])
    })
  const result = run()
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  const load = result.irBodies.find(({ functionName }) => functionName === 'load')
  assert.equal(load.abi.result.kind, 'record')
  assert.equal(load.abi.result.ownership, 'shared-refcount')
  assert.ok(load.abi.result.fields.some((field) => field.key === 'kindCode' && field.value.kind === 'scalar'))
  const reused = run('', true)
  assert.ok(reused.certificate, JSON.stringify(reused.refusals))
  assert.deepEqual(reused.emissionRefusals, [])
  const reusedLoad = reused.irBodies.find(({ functionName }) => functionName === 'load')
  assert.equal(reusedLoad.abi.result.kind, 'record')
  assert.equal(reusedLoad.abi.result.ownership, 'shared-refcount')
  const opaque = run(`if (Math.random() < 0.5) store(owner, JSON.parse('{}'));`)
  const opaqueLoad = opaque.irBodies.find(({ functionName }) => functionName === 'load')
  assert.equal(opaqueLoad.abi.result.kind, 'dynamic')
})

test('a native listener record recirculates through a module slot and a map', () => {
  const core = resolve(root, '../core/packages/core')
  const entry = resolve(fixture, 'native-operators.js')
  for (const replaceRecord of ['existing = { nativeEvent: event };', 'return (existing = { nativeEvent: event }, existing);']) {
    const result = compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      statedModuleSet: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const owner = document.createElement('button');
        let waiting = null;
        const map = new Map();
        /** @param {Event} event */
        function inspect(event) { return event.target === owner; }
        function keep(existing, event) {
          if (existing === null || existing.nativeEvent !== event) ${replaceRecord}
          return existing;
        }
        function replay(queued) { return inspect(queued.nativeEvent); }
        function run() { if (waiting !== null) replay(waiting); map.forEach(replay); }
        function listener(name, event) {
          console.log(name, inspect(event));
          waiting = keep(waiting, event);
          map.set(name, keep(map.get(name) || null, event));
        }
        owner.addEventListener('click', listener.bind(null, 'click'));
        owner.addEventListener('keydown', listener.bind(null, 'keydown'));
        owner.addEventListener('focusin', run);
      `
        ]
      ])
    })
    assert.ok(result.certificate, JSON.stringify(result.refusals))
    assert.deepEqual(result.emissionRefusals, [])
    const keep = result.irBodies.find(({ functionName }) => functionName === 'keep')
    const replay = result.irBodies.find(({ functionName }) => functionName === 'replay')
    const parameter = keep.abi.parameters[0].value
    assert.equal(parameter.kind, 'record')
    assert.equal(parameter.ownership, 'shared-refcount')
    assert.equal(keep.abi.parameters[1].value.protocol, 'Event')
    const returned = keep.abi.result
    assert.equal(returned.kind, 'tagged-union')
    assert.deepEqual(returned.arms.map((a) => a.value.kind).sort(), ['null', 'record', 'undefined'])
    const queued = replay.abi.parameters[0].value
    assert.equal((queued.kind === 'optional' ? queued.payload : queued).kind, 'record')
    const gets = [...replay.blocks.values()].flatMap(({ operations }) => operations.filter(({ kind }) => kind === 'get'))
    assert.ok(gets.some(({ result }) => result.representation.protocol === 'Event'))
  }
})

test('a returned record preserves its original payload and exact member snapshot', () => {
  const core = resolve(root, '../core/packages/core')
  const entry = resolve(fixture, 'native-operators.js')
  for (const [seed, config, absent, certificates] of [
    ['{}', "{ onClick: () => 'tap' }", true, true],
    ["{ ref: 'live' }", "{ onClick: () => 'tap' }", false, true],
    ['{}', "{ ref: 'copied', onClick: () => 'tap' }", false, false]
  ]) {
    const result = compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          function wrap(props) {
            var refProp = props.ref;
            return { ref: void 0 !== refProp ? refProp : null, data: props };
          }
          function build(config, child) {
            const props = ${seed};
            for (const key in config) if (config.hasOwnProperty(key)) props[key] = config[key];
            props.children = child;
            return wrap(props);
          }
          const result = build(${config}, 'label');
          console.log(result.data.children, result.ref);
          `
        ]
      ])
    })
    const snapshot = [...result.graph.operations.values()].find(
      (operation) =>
        operation.family === 'property' &&
        operation.internalMethod === 'get' &&
        operation.caller.kind === 'function' &&
        operation.operands.some(({ role, source }) => role === 'key' && source.kind === 'constant' && source.text === 'ref')
    )
    assert.ok(snapshot)
    assert.equal(snapshot.exactLiteralMemberAbsent === true, absent)
    assert.equal(Boolean(result.certificate), certificates, JSON.stringify(result.refusals))
    if (certificates) {
      assert.deepEqual(result.emissionRefusals, [])
      const wrapper = result.irBodies.find(({ functionName }) => functionName === 'wrap')
      assert.match(wrapper.abi.parameters[0].value.kind, /^record(?:-with-index)?$/)
    } else {
      assert.ok(result.refusals.some(({ key }) => key === 'property-access:record:get:native-data-slot'))
    }
  }
})

test('a prefixed sidecar store selects its original record from a wider native payload', () => {
  const core = resolve(root, '../core/packages/core')
  const entry = resolve(fixture, 'native-operators.js')
  for (const [extra, expected] of [
    ['', 'record'],
    ["complete(make(5, 'live'), button); commit(make(27, 'live'), link);", 'tagged-union'],
    ["complete(make(5, JSON.parse('42')), button); commit(make(27, JSON.parse('42')), link);", 'dynamic']
  ]) {
    const result = compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          const key = '__listener$' + Math.random().toString(36);
          const button = document.createElement('button');
          const link = document.body.firstChild;
          if (link === null) throw Error('missing');
          function bag(name) {
            const props = {};
            props.tap = () => name;
            props.disabled = false;
            return { props };
          }
          const props = bag('tap').props;
          function Fiber(tag, pending) {
            this.tag = tag;
            this.pendingProps = pending;
          }
          function make(tag, pending) { return new Fiber(tag, pending); }
          function complete(fiber, node) {
            var pending = fiber.pendingProps;
            switch (fiber.tag) {
              case 5:
                if ('string' === typeof pending.is) console.log(pending.is);
                node[key] = pending;
                return;
              case 3: pending = false; console.log(pending); return;
            }
          }
          function write(node, pending) { node[key] = pending; }
          function commit(fiber, node) {
            switch (fiber.tag) {
              case 27: {
                let pending;
                node !== null && ((pending = fiber.pendingProps), write(node, pending));
                break;
              }
            }
          }
          function read(owner) { return owner[key]; }
          const root = make(3, 'foreign'), host = make(5, props), extra = make(27, props);
          complete(host, button); complete(root, button);
          commit(extra, link); commit(root, link);
          ${extra}
          console.log(read(link), read(button));
          `
        ]
      ])
    })
    assert.ok(result.certificate, JSON.stringify(result.refusals))
    for (const functionName of ['complete', 'write']) {
      const body = result.irBodies.find((body) => body.functionName === functionName)
      const store = [...body.blocks.values()]
        .flatMap(({ operations }) => operations)
        .find((operation) => operation.kind === 'set' && typeof operation.nativeDomExtensionWrite === 'string')
      assert.ok(store, functionName)
      if (expected === 'dynamic' && functionName === 'complete') {
        assert.notEqual(store.value.representation.kind, 'record', functionName)
      } else {
        assert.equal(store.value.representation.kind, expected, functionName)
      }
      if (functionName === 'write') assert.equal(body.abi.parameters[1].value.kind, expected)
    }
    if (expected === 'record') {
      const commit = result.irBodies.find(({ functionName }) => functionName === 'commit')
      const stores = [...commit.blocks.values()].flatMap(({ operations }) => operations)
      assert.ok(stores.some((operation) => operation.kind === 'get' && operation.result.representation.kind === 'record'))
      assert.ok(
        stores.some(
          (operation) =>
            operation.kind === 'binding-write' &&
            operation.lineage.includes('|BinaryExpression|') &&
            operation.value.representation.kind === 'record'
        )
      )
    }
    if (expected !== 'dynamic') assert.deepEqual(result.emissionRefusals, [])
  }
})

test('a grouped caller tag selects the host receiver of a prefixed listener lookup', () => {
  const core = resolve(root, '../core/packages/core')
  const entry = resolve(fixture, 'native-operators.js')
  const analysis = (extraWriter = '', extraLocalWrite = '', install = "button[key] = {tap: () => 'tap', disabled: false};") =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const key = '__listener$' + Math.random().toString(36);
        const button = document.createElement('button');
        ${install}
        ${extraWriter}
        function Fiber(tag) { this.tag = tag; this.state = null; this.kind = 'button'; }
        function make(tag) { return new Fiber(tag); }
        function initialize(fiber) {
          switch (fiber.tag) {
            case 3: fiber.state = {root: true}; break;
            case 5: fiber.state = button; break;
            case 27: fiber.state = button; break;
          }
        }
        function listener(instance, name) {
          var owner = instance.state;
          if (owner === null) return null;
          var props = owner[key] || null;
          ${extraLocalWrite}
          if (props === null) return null;
          owner = props[name];
          guard: switch (name) {
            case "tap":
              (props = !props.disabled) ||
                ((instance = instance.kind), (props = !("button" === instance)));
              instance = !props;
              break guard;
            default: instance = false;
          }
          if (instance) return null;
          if (owner && typeof owner !== 'function') throw Error(typeof owner);
          return owner;
        }
        function route(rows, name) {
          for (let i=0; i<rows.length; ++i) {
            let fiber = rows[i];
            const peer = fiber;
            let tag;
            tag = peer.tag;
            (5 !== tag && 27 !== tag) || fiber === null || console.log(listener(fiber, name)?.());
          }
        }
        const root = make(3), host = make(5);
        initialize(root); initialize(host); route([root, host], 'tap');
        `
        ]
      ])
    })
  const result = analysis()
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  const listener = result.irBodies.find(({ functionName }) => functionName === 'listener')
  const operations = [...listener.blocks.values()].flatMap(({ operations }) => operations)
  const reader = operations.find(({ kind, nativeDomExtensionRead }) => kind === 'get' && nativeDomExtensionRead)
  assert.equal(reader.receiver.representation.native, 'gea::embedded::ui::NodeHandle')
  assert.equal(reader.result.representation.kind, 'optional')
  assert.equal(reader.result.representation.payload.kind, 'record')
  assert.match(result.source, /gea::host::element::getOwnNativeProperty</)
  const propsLookup = operations.find(({ kind, result }) => kind === 'get' && result.representation.kind === 'function-value-dispatch')
  assert.equal(propsLookup.receiver.representation.kind, 'record')
  assert.equal(propsLookup.receiver.representation.ownership, 'shared-refcount')
  assert.ok(
    operations.some(
      ({ kind, result }) =>
        kind === 'phi' && result.representation.kind === 'record' && result.representation.ownership === 'shared-refcount'
    )
  )
  for (const alternate of [
    analysis('if (Math.random() > 0.5) button[key] = 0;'),
    analysis('', 'if (Math.random() > 0.5) props = JSON.parse("{\\"tap\\":null}");')
  ]) {
    const body = alternate.irBodies?.find(({ functionName }) => functionName === 'listener')
    const reads = body ? [...body.blocks.values()].flatMap(({ operations }) => operations) : []
    const lookup = reads
      .filter((operation) => {
        if (operation.kind !== 'get') return false
        const owner = alternate.graph.operations.get(alternate.graph.results.get(operation.lineage))
        return owner?.family === 'property' && owner.keyIsComputed
      })
      .at(-1)
    assert.equal(lookup?.receiver.representation.kind, 'dynamic')
  }
  const namedField = (compileResult) =>
    [...compileResult.graph.operations.values()].find(
      (operation) =>
        operation.family === 'property' &&
        operation.internalMethod === 'get' &&
        operation.operands.some(({ role, source }) => role === 'key' && source.kind === 'constant' && source.text === 'disabled')
    )
  const absent = analysis('', '', "button[key] = {tap: () => 'tap'};")
  assert.ok(absent.certificate, JSON.stringify(absent.refusals))
  assert.deepEqual(absent.emissionRefusals, [])
  assert.equal(namedField(absent)?.exactLiteralMemberAbsent, true)
  assert.equal(namedField(absent)?.normalResult, 'undefined')
  assert.notEqual(namedField(result)?.exactLiteralMemberAbsent, true)
  const mutated = analysis(
    '',
    '',
    `
    const installed = {tap: () => 'tap'};
    button[key] = installed;
    installed.disabled = true;
  `
  )
  assert.notEqual(namedField(mutated)?.exactLiteralMemberAbsent, true)
})

test('a same-binding owner fallback retains actual native Document and null results', () => {
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const entry = resolve(fixture, 'native-resource-owner.js')
  const analyze = (use) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const element = document.createElement("div");
        function make(owner) {
          return (owner.ownerDocument || owner).createElement("style");
        }
        ${use}
      `
        ]
      ])
    })

  const mixed = analyze('make(Math.random() ? document : element);')
  assert.ok(mixed.source, JSON.stringify(mixed.emissionRefusals))
  const gets = (result) => {
    const body = result.irBodies.find((candidate) => candidate.functionName === 'make')
    return [...body.blocks.values()].flatMap((block) => block.operations).filter((operation) => operation.kind === 'get')
  }
  const [ownerRead, factoryRead] = gets(mixed)
  assert.equal(ownerRead.result.representation.kind, 'optional')
  assert.equal(ownerRead.result.representation.absence, 'null')
  const value = ownerRead.result.representation.payload
  assert.equal(value.protocol, 'Document')
  assert.equal(value.nonNullableCarrier, true)
  assert.equal(factoryRead.receiver.representation.protocol, 'Document')

  for (const use of [
    'make(Math.random() ? document : { ownerDocument: element });',
    'Object.defineProperty(element, "ownerDocument", { value: null }); make(Math.random() ? document : element);'
  ]) {
    assert.equal(gets(analyze(use))[1].receiver.representation.kind, 'tagged-union')
  }
})

test('text content is a native string on node handles and null on the document', () => {
  const handle = (protocol, native) => ({ kind: 'native-handle', protocol, version: 1, native, bases: [], call: null, construct: null })
  const hosts = { members: geaHostMembers() }
  const element = handle('Element', 'gea::embedded::ui::NodeHandle')
  const document = handle('Document', 'gea::host::DocumentFacade')
  assert.match(hostUnionGetterOf(hosts, element, 'textContent', { kind: 'string' })?.emit, /domTextContent/)
  assert.match(hostUnionGetterOf(hosts, document, 'textContent', { kind: 'null' })?.emit, /nullptr/)
  assert.equal(hostUnionGetterOf(hosts, document, 'textContent', { kind: 'string' }), null)
})

test('native node getters retain their distinct undefined and null result lanes', () => {
  const hosts = { members: geaHostMembers() }
  const node = {
    kind: 'native-handle',
    protocol: 'Node',
    version: 1,
    native: 'gea::embedded::ui::NodeHandle',
    referenceIdentity: true,
    call: null,
    construct: null
  }
  const text = { kind: 'string' }
  const optional = (absence) => ({ kind: 'optional', payload: text, absence })
  for (const [member, absence, other, getterName] of [
    ['data', 'undefined', 'null', /characterData\(\)/],
    ['nodeValue', 'null', 'undefined', /characterData\(\)/],
    ['contentEditable', 'undefined', 'null', /domContentEditable\(\)/]
  ]) {
    const getter = hostUnionGetterOf(hosts, node, member, optional(absence))
    assert.deepEqual(getter?.result, optional(absence))
    assert.match(getter.emit, getterName)
    assert.equal(hostUnionGetterOf(hosts, node, member, optional(other)), null)
    assert.equal(hostUnionGetterOf(hosts, node, member, text), null)
    assert.equal(
      hostUnionGetterOf(hosts, { ...node, protocol: 'Document', native: 'gea::host::DocumentFacade' }, member, optional(absence)),
      null
    )
  }
})

test('native namespace getters retain null when a mixed read also yields undefined', () => {
  const receiver = {
    kind: 'native-handle',
    protocol: 'Element',
    version: 1,
    native: 'gea::embedded::ui::NodeHandle',
    bases: [],
    call: null,
    construct: null
  }
  const payload = { kind: 'string' }
  const nullable = { kind: 'optional', payload, absence: 'null' }
  const optional = { kind: 'optional', payload, absence: 'undefined' }
  const mixed = { kind: 'optional', payload: nullable, absence: 'undefined' }
  const hosts = { members: geaHostMembers() }
  for (const [member, method] of [
    ['namespaceURI', /namespaceURI/],
    ['prefix', /namespacePrefix/]
  ]) {
    const getter = hostUnionGetterOf(hosts, receiver, member, mixed)
    assert.deepEqual(getter?.result, nullable)
    assert.match(getter.emit, method)
    assert.equal(hostUnionGetterOf(hosts, receiver, member, optional), null)
  }
})

test('unavailable browser Range methods preserve native selection and abrupt call effects', () => {
  const entry = resolve(fixture, 'absent-native-singleton-call.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', host]
    ]),
    javaScriptSources: true,
    statedModuleSet: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
          export {};
          const selection = window.getSelection();
          console.log(selection.anchorNode === null, selection.rangeCount === 0);
          if (typeof selection.extend === 'function') selection.extend(document.body, 0);
          selection.removeAllRanges();
          function before() { console.log('before unsupported call'); return 0; }
          try { selection.addRange(before()); } catch (error) { console.log('caught selection'); }
          try { document.createRange(before()); } catch (error) { console.log('caught range'); }
          const source = { addRange(index) { console.log(index); } };
          source.addRange(before());`
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source, /state\(\)\.anchorNode/)
  assert.match(result.source, /\.rangeCount\(\)/)
  assert.match(result.source, /removeAllRanges\(\)/)
  assert.match(result.source, /before unsupported call/)
  assert.match(result.source, /caught selection/)
  assert.match(result.source, /caught range/)
  assert.doesNotMatch(result.source, /\.(?:extend|createRange)\(/)
})

test('a selected native Node family reuses the established position method on every arm', () => {
  const entry = resolve(fixture, 'factory-parameter.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (shadow) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          function Cell(tag) { this.tag = tag; this.state = null; }
          function Holder(actual) { this.container = actual; }
          function select(cell) {
            switch(cell.tag) {
              case 5: case 27: case 6: return cell.state;
              case 3: return cell.state.container;
              default: throw Error('unsupported tag');
            }
          }
          const root = new Cell(3);
          const element = document.createElement('main');
          root.state = new Holder(element);
          const text = new Cell(6);
          text.state = document.createTextNode('text');
          ${shadow}
          const child = Math.random() > 0.5 ? root : text;
          console.log(select(child).compareDocumentPosition(document.createElement('span')));`
        ]
      ])
    })
  const authenticated = (result) =>
    [...result.graph.operations.values()].some(
      (operation) =>
        operation.family === 'property' &&
        operation.nativeUnchangedHostMethod === true &&
        operation.operands.some(({ source }) => source.kind === 'constant' && source.text === 'compareDocumentPosition')
    )
  const intact = run('')
  assert.equal(authenticated(intact), true)
  assert.ok(intact.certificate, JSON.stringify(intact.refusals))
  assert.deepEqual(intact.emissionRefusals, [])
  assert.match(intact.source, /\.compareDocumentPosition\(/)
  assert.equal(authenticated(run('element.compareDocumentPosition = function () { return 73; };')), false)
})

test('a replaced parameter keeps its native carrier through the constructor argument read', () => {
  const entry = resolve(fixture, 'constructor-parameter.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', host]
    ]),
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
          export {};
          function Root(container) { this.container = container; }
          function createRoot(container) {
            container = new Root(container);
            return container.container;
          }
          const element = document.createElement('main');
          console.log(createRoot(element).nodeName);`
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.refusals, [])
  assert.match(result.source, /CallableObject<gea::embedded::ui::NodeHandle\(gea::embedded::ui::NodeHandle\)>/)
})

test('a factory-returned receiver keeps native field storage after the flag lifetime ends', () => {
  const entry = resolve(fixture, 'factory-parameter.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', host]
    ]),
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
          export {};
          function Fiber(tag) { this.tag = tag; this.child = this.stateNode = this.type = null; }
          function createFiber(tag) { return new Fiber(tag); }
          function Root(container) { this.container = container; this.current = null; }
          function make(container, strict) {
            container = new Root(container);
            let flags = 0;
            if (strict) flags |= 1;
            strict = createFiber(3);
            container.current = strict;
            strict.stateNode = container;
            return container;
          }
          const main = document.createElement('main');
          console.log(make(main, Math.random() > 0.5).current.stateNode.container.nodeName);`
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.refusals, [])
  assert.match(result.source, /->stateNode = \w+;/)
  assert.match(result.source, /->stateNode = .*gea::Ref<gea_record_type_/)
})

test('a native Document or Element dispatches query results through its own method', () => {
  const entry = resolve(fixture, 'native-receiver-query.js')
  const core = resolve(root, '../core/packages/core')
  const pluginOptions = new Map([
    ['gea.native-signature-core-root', core],
    ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
  ])
  const run = (selection, extra = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          let evaluations = 0;
          function selector() { evaluations++; return 'span'; }
          function count(owner) { return owner.querySelectorAll(selector()).length; }
          const element = document.createElement('main');
          element.appendChild(document.createElement('span'));
          ${extra}
          const selected = ${selection};
          try { console.log(count(selected)); } catch (error) { console.log(evaluations); }`
        ]
      ])
    })
  const mixed = 'Math.random() > 0.5 ? document : element'
  const nullable = run('Math.random() > 0.5 ? document : (Math.random() > 0.5 ? element : null)')
  assert.ok(nullable.certificate, JSON.stringify(nullable.refusals))
  assert.deepEqual(nullable.refusals, [])
  assert.ok(nullable.source, JSON.stringify(nullable.emissionRefusals))
  assert.match(nullable.source, /hostArrayResult\([^\n]*Document::instance\(\)\.querySelectorAll[^\n]*NodeHandle\([^\n]*\.querySelectorAll/)
  assert.match(
    nullable.source,
    /throwGetPropertyOfNullish<void>\(\);\n(?:[^\n]*\n){0,3}[^\n]* = gea_body_fn_decl_[^(]+\(\);\n[^\n]*hostArrayResult/
  )
  const foreign = run('Math.random() > 0.5 ? document : JSON.parse("{}")')
  assert.doesNotMatch(foreign.source ?? '', /gea_host_receiver[^\n]*querySelectorAll/)
  const shadowed = run(mixed, 'element.querySelectorAll = () => [];')
  assert.equal(shadowed.source, null)
  assert.ok(shadowed.refusals.some((refusal) => refusal.key === 'property-access:tagged-union:get:false'))
})

test('a short-circuit style reset keeps the earlier native computed-style argument', () => {
  const entry = resolve(fixture, 'style-parameter.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', host]
    ]),
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
          export {};
          function measure(instance) {
            const style = getComputedStyle(instance);
            if ("inline" === style.display) {
              const count = Date.now();
              1 === count && ((instance = instance.style), (instance.display = 'inline-block'));
            }
          }
          measure(document.createElement('main'));`
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.refusals, [])
  assert.match(result.source, /gea::host::getComputedStyle\(gea_arg_0\)/)
  assert.match(result.source, /\.display\(gea_ir::styleDisplayValue/)
  assert.doesNotMatch(result.source, /reflectSet[^\n]*display/)
})

test('a closed CommonJS callable relays a native constructor argument through require and named import', () => {
  const entry = resolve(fixture, 'constructor-relay-entry.ts')
  const library = resolve(fixture, 'constructor-relay.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (extra, named = false) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/jsx-inline-event-parameter.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
            export {};
            ${named ? "import { createRoot } from './constructor-relay';" : "const api = require('./constructor-relay');"}
            const value = ${named ? 'createRoot' : 'api.createRoot'}(document.createElement('main'));
            console.log(value.container.nodeName);
            ${extra}`
        ],
        [
          library,
          `// @ts-nocheck
            'use strict';
            function NativeRoot(container) { this.container = container; }
            function createFiberRoot(container) {
              container = new NativeRoot(container);
              return container;
            }
            exports.createRoot = function(container) {
              if (!container || container.nodeType !== 1) throw Error('bad');
              return createFiberRoot(container);
            };`
        ]
      ])
    })
  for (const named of [false, true]) {
    const closed = run('', named)
    assert.ok(closed.certificate, JSON.stringify(closed.refusals))
    assert.deepEqual(closed.emissionRefusals, [])
    assert.match(closed.source, /CallableObject<gea::Ref<[^>]+>\(gea::embedded::ui::NodeHandle\)>/)
  }
  const open = run('declare function publish(value: unknown): void; publish(api);')
  assert.ok(open.refusals.some(({ owner, reason }) => owner.includes('createRoot(container)') && reason.startsWith('function-escapes')))
  const escapedImport = run('declare function publish(value: unknown): void; publish(createRoot);', true)
  assert.ok(
    escapedImport.refusals.some(({ owner, reason }) => owner.includes('createRoot(container)') && reason.startsWith('function-escapes'))
  )
})

test('a closed private predicate keeps the native receiver passed by a CommonJS entry', () => {
  const entry = resolve(fixture, 'check-native-container.ts')
  const library = resolve(fixture, 'check-native-library.js')
  const core = resolve(root, '../core/packages/core')
  const run = (extra = '') =>
    compile({
      includeIr: true,
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/jsx-inline-event-parameter.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          import { createRoot } from './check-native-library';
          console.log(createRoot(document.createElement('main')).container.nodeName);
          ${extra}`
        ],
        [
          library,
          `// @ts-nocheck
          'use strict';
          function accepts(node) { return !(!node || (1 !== node.nodeType && 9 !== node.nodeType && 11 !== node.nodeType)); }
          function NativeRoot(node) { this.container = node; }
          function makeRoot(node) { node = new NativeRoot(node); return node; }
          exports.createRoot = function(node) { if (!accepts(node)) throw Error('bad'); return makeRoot(node); };
          exports.hydrateRoot = function(node) { return accepts(node); };`
        ]
      ])
    })
  const carrier = (result) => result.irBodies?.find((body) => body.functionName === 'accepts')?.abi.parameters[0]?.value.kind
  const native = run()
  assert.ok(native.source, JSON.stringify(native.refusals))
  assert.equal(carrier(native), 'native-handle')
  assert.doesNotMatch(native.source, /gea::literalPropertyGet<"nodeType">/)
  assert.equal(carrier(run('console.log(createRoot({nodeType:11}));')), 'tagged-union')
})

test('a document fallback preserves the native carrier into DOM traversal', () => {
  const entry = resolve(fixture, 'focus-document.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', host]
    ]),
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
          export {};
          function getActiveElement(doc) {
            doc = doc || ("undefined" !== typeof document ? document : void 0);
            if ("undefined" === typeof doc) return null;
            try { return doc.activeElement || doc.body; } catch { return doc.body; }
          }
          function leaf(node) {
            for (; node && node.firstChild;) node = node.firstChild;
            return node;
          }
          const main = document.createElement('main');
          const result = leaf(getActiveElement(main.ownerDocument));
          if (result) console.log(result.nodeName);`
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.refusals, [])
  assert.match(result.source, /CallableObject<gea::embedded::ui::NodeHandle\(gea::host::DocumentFacade\)>/)
  assert.match(result.source, /\.firstChildHandle\(\)/)
})

test('a conditional native owner helper preserves the factory receiver and result carriers', () => {
  const entry = resolve(fixture, 'conditional-native-owner.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', host]
    ]),
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
          export {};
          function getOwner(root) { return 9 === root.nodeType ? root : root.ownerDocument; }
          function make(root, type, svg) {
            const owner = getOwner(root);
            let result;
            if (svg) result = owner.createElementNS("http://www.w3.org/2000/svg", type);
            else result = owner.createElementNS("http://www.w3.org/1998/Math/MathML", type);
            return result;
          }
          const element = document.createElement('main');
          try { console.log(make(Math.random() > 0.5 ? element : undefined, 'rect', Date.now() > 0).nodeName); }
          catch { console.log('caught'); }`
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.refusals, [])
  assert.match(result.source, /documentCreateElementNS\(/)
})

test('a sequenced native placement target keeps its conditional receiver storage', () => {
  const entry = resolve(fixture, 'conditional-native-owner.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', host]
    ]),
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
          export {};
          const parent = document.createElement('main');
          const child = document.createElement('p');
          function place(parent, child, before) {
            let receiver;
            before
              ? (9 === parent.nodeType ? parent.body :
                  'HTML' === parent.nodeName ? parent.ownerDocument.body : parent).insertBefore(child, before)
              : (receiver = 9 === parent.nodeType ? parent.body :
                  'HTML' === parent.nodeName ? parent.ownerDocument.body : parent,
                receiver.appendChild(child));
          }
          place(parent, child, null);`
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.refusals, [])
  assert.match(result.source, /\.appendChild\(/)
  assert.doesNotMatch(result.source, /literalPropertyGet<"appendChild">/)
})

test('a native element factory admits an evaluated optional argument and preserves its conditional result', () => {
  const entry = resolve(fixture, 'conditional-native-owner.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (extraArgument) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          function getOwner(root) { return 9 === root.nodeType ? root : root.ownerDocument; }
          function make(root, tag, props) {
            const doc = getOwner(root);
            const el = typeof props.is === 'string'
              ? doc.createElement(tag, (console.log('options evaluated'), { is: props.is })${extraArgument})
              : doc.createElement(tag);
            document.body.appendChild(el);
          }
          make(document.createElement('main'), JSON.parse('["button"]')[0], JSON.parse('{"is":"my-button"}'));`
        ]
      ])
    })
  const accepted = run('')
  assert.ok(accepted.certificate, JSON.stringify(accepted.refusals))
  assert.match(accepted.source, /options evaluated/)
  assert.match(accepted.source, /Document::instance\(\)\.createElement/)
  assert.match(accepted.source, /createElement\(.*gea::host::detail::toString/)
  assert.doesNotMatch(accepted.source, /createElement\([^;\n]*options evaluated/)
  const element = [...accepted.graph.operations.values()].find(
    (operation) =>
      operation.family === 'binding' &&
      operation.action === 'initialize' &&
      accepted.textOfNode(operation.id.split('|').slice(1, 5).join('|'))?.startsWith('el = typeof')
  )?.declaration
  assert.equal(accepted.projection.placements.get(element)?.representation?.kind, 'native-handle')
  const unsupported = run(', true')
  assert.equal(unsupported.certificate, null)
  assert.ok(unsupported.refusals.some((refusal) => refusal.stage === 'certify'))
})

test('a late native owner choice can prove the absence of its requested member', () => {
  const entry = resolve(fixture, 'conditional-native-owner.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (install) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          function getMarker(root) {
            return (9 === root.nodeType ? root : root.ownerDocument).nativeMarker;
          }
          ${install ? 'document.nativeMarker = 1;' : ''}
          console.log(getMarker(document.createElement('main')));`
        ]
      ])
    })
  const hasAbsence = (result) =>
    [...result.graph.operations.values()].some(
      (operation) =>
        operation.family === 'property' &&
        operation.normalResult === 'undefined' &&
        operation.operands.some(
          (operand) => operand.role === 'key' && operand.source.kind === 'constant' && operand.source.text === 'nativeMarker'
        )
    )
  const absent = run(false)
  assert.ok(absent.certificate, JSON.stringify(absent.refusals))
  assert.equal(hasAbsence(absent), true)
  assert.equal(hasAbsence(run(true)), false)
})

test('a conditionally assigned native local retains its carrier after the assignment', () => {
  const entry = resolve(fixture, 'conditional-native-owner.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', host]
    ]),
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
        export {};
        function Root(container) { this.container = container; }
        function run(root, enabled) {
          let selected;
          if (enabled && ((selected = root.container), null == (9 === selected.nodeType ? selected : selected.ownerDocument).nativeMarker)) {
            console.log('branch');
          }
        }
        run(new Root(document.createElement('main')), Math.random() > 0.5);`
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  const declaration = [...result.graph.operations.values()].find(
    (operation) =>
      operation.family === 'binding' &&
      operation.action === 'declare' &&
      result.textOfNode(operation.id.split('|').slice(1, 5).join('|')) === 'selected'
  )?.declaration
  assert.equal(result.projection.placements.get(declaration)?.representation?.kind, 'native-handle')
})

test('a closed native module binding and its saved local share a carrier through recursive restoration', () => {
  const entry = resolve(fixture, 'conditional-native-owner.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (storeForeignOwner) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          var parent = null, hidden = false;
          function Fiber(tag, stateNode) { this.tag = tag; this.stateNode = stateNode; }
          function Root(containerInfo) { this.containerInfo = containerInfo; }
          function remove(depth, child) {
            switch (depth) {
              case 0:
                var saved = parent;
                parent = null;
                parent = saved;
                if (null !== parent) {
                  const container = 9 === parent.nodeType ? parent.body : 'HTML' === parent.nodeName ? parent.ownerDocument.body : parent;
                  container.removeChild(child);
                }
                break;
              case 1:
                saved = parent;
                parent = null;
                remove(0, child);
                parent = saved;
                break;
              case 2:
                hidden = (saved = hidden) || depth > 3;
                hidden = saved;
                break;
            }
          }
          function commit(root, child) {
            switch (root.tag) {
              case 3: parent = root.stateNode.containerInfo; break;
              case 5: parent = root.stateNode; break;
            }
            ${storeForeignOwner ? "if (Math.random() > 0.5) parent = { nodeType: 1, nodeName: 'HTML', ownerDocument: 7 };" : ''}
            remove(Math.random() > 0.6 ? 1 : Math.random() > 0.5 ? 2 : 0, child);
            parent = null;
          }
          const outer = document.createElement('main');
          const child = document.createElement('em');
          outer.appendChild(child);
          const roots = [new Fiber(3, new Root(outer)), new Fiber(5, outer)];
          commit(roots[Math.random() > 0.5 ? 0 : 1], child);`
        ]
      ])
    })
  const placement = (result, name) => {
    const binding = [...result.graph.operations.values()].find(
      (operation) =>
        operation.family === 'binding' &&
        operation.action === 'initialize' &&
        result.textOfNode(operation.id.split('|').slice(1, 5).join('|'))?.startsWith(`${name} =`)
    )
    return result.projection.placements.get(binding?.declaration)?.representation?.kind
  }
  const accepted = run(false)
  assert.ok(accepted.certificate, JSON.stringify(accepted.refusals))
  assert.ok(accepted.source)
  assert.equal(placement(accepted, 'parent'), 'native-handle')
  assert.equal(placement(accepted, 'saved'), 'native-handle')
  const rejected = run(true)
  assert.notEqual(placement(rejected, 'parent'), 'native-handle')
})

test('the native Window iframe interface uses the host instance predicate and cannot be constructed', () => {
  const entry = resolve(fixture, 'native-iframe-interface.ts')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (source) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      sourceOverlay: new Map([[entry, source]])
    })
  const native = run(`export {};
    const node = document.createElement('iframe');
    const view = Math.random() > 0.5 ? window : document.defaultView;
    console.log(node instanceof window.HTMLIFrameElement ? "one" : "none");
    console.log(node instanceof view.HTMLIFrameElement ? "one" : "none");`)
  assert.ok(native.certificate, JSON.stringify(native.refusals))
  assert.deepEqual(native.refusals, [])
  assert.match(native.source, /gea::host::window/)
  assert.equal((native.source.match(/gea::host::isHtmlIFrame\(/g) ?? []).length, 2)
  const illegal = run('export {}; new window.HTMLIFrameElement();')
  assert.equal(illegal.diagnostics.clean, false)
  assert.ok(illegal.diagnostics.diagnostics.some(({ id }) => id.includes('/2351/')))
})

test('a later array initializer is bypassed by a proven abrupt host initializer', () => {
  const entry = resolve(fixture, 'pseudo-element.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (origin) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          class Viewer {
            constructor(selector) { this._scope = ${origin}; this._selector = selector; }
            read() {
              var scope = this._scope, selector = this._selector,
                animations = scope.getAnimations({subtree:true}), result = [], i = 0;
              for (; i < animations.length; i++) {
                var effect = animations[i].effect;
                if (effect !== null && effect.target === scope && effect.pseudoElement === selector) result.push(animations[i]);
              }
              return result.length;
            }
          }
          try { console.log(new Viewer('p').read()); } catch { console.log('caught'); }`
        ]
      ])
    })
  const collectionRefusals = (result) => result.refusals.filter(({ key }) => key.startsWith('census:collection:'))
  assert.deepEqual(collectionRefusals(run('document.documentElement')), [])
  assert.ok(collectionRefusals(run('JSON.parse("{}")')).length > 0)
})

test('a native traversal can rebind an inferred parameter without losing its host carrier', () => {
  const entry = resolve(fixture, 'pseudo-element.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (next) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          const root = document.createElement('section');
          root.appendChild(document.createElement('span'));
          root.appendChild(document.createElement('b'));
          function advance(node) { return node; }
          function opaque(node) { return JSON.parse('{"nodeType":1}'); }
          function choose(node) {
            for (; node && 1 === node.nodeType;) {
              if (node.nodeName === 'B') return node;
              node = ${next};
            }
            return null;
          }
          const selected = choose(root.firstChild);
          if (selected !== null) console.log(getComputedStyle(selected).display);`
        ]
      ])
    })
  for (const next of ['node.nextSibling', 'advance(node.nextSibling)']) {
    const native = run(next)
    assert.ok(native.certificate, JSON.stringify(native.refusals))
    assert.deepEqual(native.loweringBlockers, [])
    assert.deepEqual(native.emissionRefusals, [])
    assert.match(native.source, /gea::host::getComputedStyle\(/)
    assert.doesNotMatch(native.source, /Value::box\([^\n]*NodeHandle/)
  }
  const dynamic = run('opaque(node.nextSibling)')
  assert.equal(dynamic.source, null)
  assert.ok(
    dynamic.refusals.some(
      ({ key, reason }) => key === 'call-abi:checked-native-arguments' && reason.includes('gea::embedded::ui::NodeHandle')
    )
  )
})

test('an untyped host factory call publishes its provider backing without media wrappers', () => {
  const entry = resolve(fixture, 'pseudo-element.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (store = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
      export {};
      function make(owner, tag) { return owner.createElement(tag); }
      const owner = Math.random() > 0.5 ? document.body.ownerDocument : undefined;
      ${store}
      try { console.log(make(owner, 'audio').nodeName, make(owner, 'video').nodeName); }
      catch { console.log('caught'); }
    `
        ]
      ])
    })
  const result = run()
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  const factory = [...result.graph.operations.values()].find(
    (operation) => operation.family === 'invocation' && operation.resultDivergence.kind === 'native-factory-backing-result'
  )
  assert.ok(factory, 'the untyped factory invocation must publish the provider result itself')
  assert.match(result.source, /gea::host::throwGetPropertyOfNullish<void>\(\)/)
  assert.doesNotMatch(result.source, /Value::box\([^\n]*NodeHandle/)
  const replaced = run('if (owner) owner.createElement = function () { return { nodeName: "replacement" }; };')
  assert.ok(
    ![...replaced.graph.operations.values()].some(
      (operation) => operation.family === 'invocation' && operation.resultDivergence.kind === 'native-factory-backing-result'
    )
  )
})

test('a deferred native callback keeps the exact bound constructor argument', () => {
  const entry = resolve(fixture, 'pseudo-element.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (registration, setup = '', after = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/jsx-component-timer-initialization.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      includeIr: true,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          function Root(container) { this.containerInfo = container; }
          function commit(root) { console.log(root.containerInfo.nodeName); }
          const root = new Root(document.createElement('main'));
          ${setup}
          const callback = commit.bind(null, root);
          ${registration};
          ${after}
          commit(root);`
        ]
      ])
    })
  const alias = 'let timer = "function" === typeof setTimeout ? setTimeout : void 0;'
  const microtaskAlias = 'let microtask = "function" === typeof queueMicrotask ? queueMicrotask : void 0;'
  for (const result of [
    run('setTimeout(callback, 1)'),
    run('timer(callback, 1)', alias),
    run('queueMicrotask(callback)'),
    run('microtask(callback)', microtaskAlias)
  ]) {
    assert.ok(result.certificate, JSON.stringify(result.refusals))
    assert.deepEqual(result.loweringBlockers, [])
    assert.deepEqual(result.emissionRefusals, [])
    assert.doesNotMatch(result.source, /Value::box\([^\n]*NodeHandle/)
  }
  for (const result of [
    run('timer(callback, 1)', `${alias} timer = JSON.parse('{}').timer;`),
    run('setTimeout(callback, 1)', `globalThis.setTimeout = JSON.parse('{}').timer;`),
    run('setTimeout(callback, 1)', '', `JSON.parse('{}').take(callback);`),
    run('microtask(callback)', `${microtaskAlias} microtask = JSON.parse('{}').enqueue;`),
    run('queueMicrotask(callback)', `globalThis.queueMicrotask = JSON.parse('{}').enqueue;`)
  ]) {
    assert.ok(result.refusals.some(({ owner, reason }) => owner.startsWith('commit(root)') && reason.startsWith('function-escapes')))
  }
})

test('known native property membership selects the completed module initialization branch', () => {
  const entry = resolve(fixture, 'pseudo-element.js')
  const core = resolve(root, '../core/packages/core')
  const run = (store = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          const hostReady = typeof window !== 'undefined' && typeof window.document !== 'undefined';
          let supported = false;
          if (hostReady) {
            let present = 'oninput' in document;
            if (!present) {
              const probe = document.createElement('div');
              probe.setAttribute('oninput', 'return;');
              present = typeof probe.oninput === 'function';
            }
            supported = present && (!document.documentMode || 9 < document.documentMode);
          }
          ${store}
          function handle() {
            if (supported) console.log('native input marker');
            else console.log('browser fallback marker');
          }
          handle();`
        ]
      ])
    })
  const exact = run()
  assert.ok(exact.source, JSON.stringify(exact.refusals))
  assert.match(exact.source, /native input marker/)
  assert.doesNotMatch(exact.source, /browser fallback marker/)
  const written = run('supported = Math.random() > 0.5;')
  assert.ok(written.source, JSON.stringify(written.refusals))
  assert.match(written.source, /browser fallback marker/)
})

test('a provider string argument inserts ToString only for the intact unary native call', () => {
  const entry = resolve(fixture, 'pseudo-element.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (argument, store = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      includeIr: true,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          function sample(flag) {
            const text = flag ? true : null;
            ${store}
            return document.createTextNode(${argument}).textContent;
          }
          console.log(sample(Math.random() > 0.5));`
        ]
      ])
    })
  const receipts = (result) =>
    [...result.graph.operations.values()].filter((operation) => operation.family === 'invocation' && operation.nativeStringArgument === 0)
  const intact = run('text')
  assert.equal(receipts(intact).length, 1)
  assert.ok(intact.source, JSON.stringify(intact.refusals))
  assert.match(intact.source, /\.has_value\(\).*toStringNull\(\)/)
  assert.match(intact.source, /Document::instance\(\)\.createText\(/)
  assert.equal(receipts(run('')).length, 0)
  assert.equal(receipts(run('{ toString() { return "custom"; } }')).length, 0)
  assert.equal(receipts(run('text', 'document.createTextNode = function() { return { textContent: "replacement" }; };')).length, 0)
})

test('a closed native recursive traversal admits a broader host result from its back edge', () => {
  const entry = resolve(fixture, 'pseudo-element.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (additionalCaller) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          const element = document.createElement('div');
          element.appendChild(document.createElement('head'));
          function walk(container) {
            for (let child = container.firstChild; child; child = child.nextSibling) {
              if (child.nodeName === 'HEAD') walk(child);
            }
          }
          walk(element);
          ${additionalCaller}`
        ]
      ])
    })
  const native = run('')
  assert.ok(native.certificate, JSON.stringify(native.refusals))
  assert.deepEqual(native.loweringBlockers, [])
  assert.deepEqual(native.emissionRefusals, [])
  assert.doesNotMatch(native.source, /Value::box\([^\n]*NodeHandle/)
  const opaque = run(`walk(JSON.parse('{"firstChild":null}'));`)
  assert.ok(opaque.refusals.some(({ key }) => key === 'census:parameter:recursive-derived-argument-unresolved'))
})

test('final caller validation retains the native argument from a completed property assignment', () => {
  const entry = resolve(fixture, 'pseudo-element.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (storeGuard, memberWrites = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          function Owner(container) { this.container = container; }
          function make(container) { return new Owner(container); }
          function walk(container) {
            for (let child = container.firstChild; child; child = child.nextSibling) console.log(child.nodeName);
          }
          function visit(record) {
            let current = record;
            switch (record.kind) {
              case 3:
                ${storeGuard} current = record.owner.container;
                ${memberWrites}
                walk(current);
            }
          }
          const owner = make(document.createElement('div'));
          visit({kind: 3, owner});`
        ]
      ])
    })
  const native = run('')
  assert.ok(native.certificate, JSON.stringify(native.refusals))
  assert.deepEqual(native.loweringBlockers, [])
  assert.deepEqual(native.emissionRefusals, [])
  assert.match(native.source, /\.firstChildHandle\(\)/)
  assert.doesNotMatch(native.source, /Value::box\([^\n]*NodeHandle/)
  const memberWrites = [
    "current.textContent = 'a';",
    "current.textContent = 'b';",
    "current.textContent = 'c';",
    "current.textContent = 'd';"
  ].join('\n')
  const withMemberWrites = run('', memberWrites)
  assert.ok(withMemberWrites.source, JSON.stringify(withMemberWrites.refusals))
  assert.match(withMemberWrites.source, /\.firstChildHandle\(\)/)
  assert.doesNotMatch(withMemberWrites.source, /Value::box\([^\n]*NodeHandle/)
  const mixed = run('if (Math.random() > 0.5)')
  assert.ok(mixed.refusals.some(({ owner, reason }) => owner?.startsWith('walk(container)') || reason.includes('for Node@1')))
})

test('a condition assignment supplies its authenticated native property result to a private argument', () => {
  const entry = resolve(fixture, 'pseudo-element.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (origin) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          const root = document.createElement('main');
          root.appendChild(document.createElement('section'));
          function measure(item) { return item.nodeName; }
          function visit(record) {
            let current = record.payload;
            let occupied;
            if ((occupied = current = ${origin})) console.log(measure(current));
            current = record.payload.label;
            console.log(current);
          }
          visit({payload: {label: 'text'}});`
        ]
      ])
    })
  const receiverOf = (result) => {
    const operation = [...result.graph.operations.values()].find(
      (item) => item.family === 'property' && result.textOfNode(item.id.split('|').slice(1, 5).join('|')) === 'item.nodeName'
    )
    assert.ok(operation)
    return result.representations.deriver.derive(operation.operands.find(({ role }) => role === 'receiver').type)
  }
  const native = receiverOf(run('root.firstChild'))
  assert.equal(native.kind, 'native-handle')
  assert.equal(native.protocol, 'Node')
  assert.notEqual(receiverOf(run('JSON.parse("{\\"nodeName\\":\\"foreign\\"}")')).kind, 'native-handle')
})

test('only the authenticated style provider checks a dynamic element at its boundary', () => {
  const entry = resolve(fixture, 'index.ts')
  const core = resolve(root, '../core/packages/core')
  const run = (source) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([[entry, '// @ts-nocheck\nexport {}; declare const input: any; ' + source]])
    })
  const dynamic = run('console.log(getComputedStyle(input).display)')
  assert.ok(dynamic.certificate, JSON.stringify(dynamic.refusals))
  assert.match(dynamic.source, /gea::host::getComputedStyle\(gea::runtime::host::requireElementArgument<gea::embedded::ui::NodeHandle>/)
  const native = run("console.log(getComputedStyle(document.createElement('main')).display)")
  assert.ok(native.certificate, JSON.stringify(native.refusals))
  assert.doesNotMatch(native.source, /requireElementArgument|Value::box[^\n]*NodeHandle/)
  const shadow = run('function getComputedStyle(value: any) { return value } console.log(getComputedStyle(input))')
  assert.ok(shadow.certificate, JSON.stringify(shadow.refusals))
  assert.doesNotMatch(shadow.source, /requireElementArgument/)
})

test('checked native overload receives its evaluated native sum without adapting it to Element', () => {
  const entry = resolve(fixture, 'index.ts')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', host]
    ]),
    javaScriptSources: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
        export {};
        let count = 0;
        function pseudo() { count++; return "::before"; }
        function measure(node: import('../../../../core/packages/core/index.js').Node | null | undefined) {
          try { console.log(getComputedStyle(node, pseudo()).display); }
          catch { console.log("caught"); }
        }
        const element = document.createElement('main');
        measure(element.firstChild);
        measure(undefined);
        console.log(count);`
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify({ diagnostics: result.diagnostics.diagnostics, refusals: result.refusals }))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source, /gea::host::getComputedStyle\(/)
  assert.match(result.source, /gea_host_arg_0\.index\(\)/)
  assert.doesNotMatch(result.source, /(?:Value::box|typedHostValue)[^\n]*NodeHandle/)
  const checked = [...result.graph.operations.values()].find(
    (operation) => operation.family === 'invocation' && operation.checkedNativeArguments
  )
  assert.deepEqual(
    checked?.checkedNativeArguments.carriers.map(({ ordinal }) => ordinal),
    [0]
  )
})

test('checked native overload dispatches a required optional around distinct native arms', () => {
  const entry = resolve(fixture, 'index.ts')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', host]
    ]),
    javaScriptSources: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      type Node = import('../../../../core/packages/core/index.js').Node;
      type Button = import('../../../../core/packages/core/index.js').ButtonElement;
      let count = 0;
      function pseudo() { count++; return "::before"; }
      function measure(node: Node | Button | null) {
        try { console.log(getComputedStyle(node, pseudo()).display); }
        catch { console.log('caught'); }
      }
      const element = document.createElement('button');
      const root = document.createElement('main');
      root.appendChild(element);
      measure(element);
      measure(root.firstChild);
      measure(null);
      console.log(count);
    `
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source, /gea_host_arg_0\.has_value\(\)/)
  assert.match(result.source, /gea_host_arg_1\.index\(\)/)
  assert.match(result.source, /gea::host::getComputedStyle\(nullptr,/)
  assert.doesNotMatch(result.source, /Value::box\([^\n]*NodeHandle/)
})

test('explicit native node listener add and remove share the typed callback and capture path', () => {
  const entry = resolve(fixture, 'pseudo-element.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', host]
    ]),
    javaScriptSources: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
        export {};
        const node = document.createElement('button');
        function listener() { console.log('native click'); }
        node.addEventListener('click', listener, true);
        const alias = listener;
        node.removeEventListener('click', alias, { capture: true });`
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source, /gea::runtime::host::addDomEventListener\(/)
  assert.match(result.source, /gea::runtime::host::removeDomEventListener\(/)
  assert.doesNotMatch(result.source, /Value::box\([^\n]*NodeHandle/)
})

test('a shared provider method preserves native receiver arms and nullish lookup order', () => {
  const entry = resolve(fixture, 'index.ts')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (store) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
      export {};
      type Node = import('../../../../core/packages/core/index.js').Node;
      type Button = import('../../../../core/packages/core/index.js').ButtonElement;
      const root = document.createElement('button');
      root.appendChild(document.createTextNode('label'));
      let count = 0;
      function listener() {}
      function argument() { count++; return true; }
      function remove(node: Button | Node | null | undefined) {
        try { node.removeEventListener('click', listener, argument()); }
        catch { console.log('caught'); }
      }
      ${store}
      remove(root);
      remove(root.firstChild);
      remove(null);
      remove(undefined);
      console.log(count);
    `
        ]
      ])
    })
  const sharedGets = (result) =>
    (result.irBodies ?? []).flatMap((body) =>
      [...body.blocks.values()].flatMap((block) =>
        block.operations.filter((operation) => operation.kind === 'get' && operation.hostMethod?.sharedNativeReceiver)
      )
    )
  const native = run('')
  assert.ok(native.certificate, JSON.stringify(native.refusals))
  assert.deepEqual(native.loweringBlockers, [])
  assert.deepEqual(native.emissionRefusals, [])
  const gets = sharedGets(native)
  assert.equal(gets.length, 1)
  assert.equal(gets[0].hostMethod.member, 'removeEventListener')
  assert.match(native.source, /gea::host::throwGetPropertyOfNullish<void>\(\)/)
  assert.match(native.source, /removeDomEventListener\(/)
  assert.doesNotMatch(native.source, /Value::box\([^\n]*NodeHandle/)
  assert.equal(sharedGets(run('Object.defineProperty(root, "removeEventListener", { value() {} });')).length, 0)
})

test('ordinary DOM getter roots retain reflected reads through inert observations', () => {
  const entry = resolve(fixture, 'pseudo-element.js')
  const core = resolve(root, '../core/packages/core')
  const run = (extra = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        function editable(elem) {
          var name = elem && elem.nodeName && elem.nodeName.toLowerCase();
          return name && (('input' === name && 'text' === elem.type) || 'textarea' === name);
        }
        const body = document.body;
        ${extra}
        console.log(editable(body), editable(document.activeElement), editable(document.createTextNode('x')), editable(window));
      `
        ]
      ])
    })
  const reflected = (result) =>
    [...result.graph.operations.values()].filter((operation) => operation.family === 'property' && operation.nativeReflectedStringRead)
  const normal = reflected(run())
  assert.equal(normal.length, 1)
  assert.equal(normal[0].nativeReflectedStringRead.optional, true)
  assert.equal(reflected(run('void (body instanceof window.HTMLIFrameElement); void body.scrollTop;')).length, 1)
  assert.equal(
    reflected(
      run(`
    const parent = body.parentNode;
    if (parent) {
      const saved = { element: parent, left: parent.scrollLeft, top: parent.scrollTop };
      console.log(saved.left, saved.top, editable(saved.element));
    }
  `)
    ).length,
    1
  )
  assert.equal(reflected(run('Object.defineProperty(body, "nodeName", {value: "INPUT"});')).length, 0)
  assert.equal(reflected(run('Object.defineProperty(body, "scrollTop", { get() { return 7 } }); void body.scrollTop;')).length, 0)
  assert.equal(
    reflected(
      run(`
    const candidate = Math.random() > 0.5 ? window : { HTMLIFrameElement: { [Symbol.hasInstance](value) { console.log(value); } } };
    void (body instanceof candidate.HTMLIFrameElement);
  `)
    ).length,
    0
  )
  assert.equal(reflected(run('console.log(editable({ nodeName: "INPUT", type: "text" }));')).length, 0)
})

test('native scroll publication preserves only closed protected property observations', async () => {
  const entry = resolve(fixture, 'pseudo-element.js')
  const core = resolve(root, '../core/packages/core')
  const prove = (body, target = 'owner', registration = '', extra = '', statedModuleSet = true, plugins = [geaPlugin]) => {
    const result = compile({
      plugins,
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const owner = document.body;
        function dispatch(name, event) { ${body} }
        const listener = dispatch.bind(null, "scroll");
        ${registration || `${target}.addEventListener("scroll", listener);`}
        ${extra}
        owner.scrollTop = 42;
        function editable(node) {
          const name = node && node.nodeName && node.nodeName.toLowerCase();
          return name && ("input" === name && "text" === node.type);
        }
        console.log(editable(owner), editable(document.createElement("input")), editable(window));
      `
        ]
      ])
    })
    const operations = [...result.graph.operations.values()]
    if (extra.includes('<div')) assert.ok(operations.some((operation) => operation.family === 'element'))
    return operations.some((operation) => operation.family === 'property' && operation.nativeReflectedStringRead !== undefined)
  }
  assert.equal(prove('void event.target.nodeName;'), true)
  const cliPlugins = await loadCliPlugins([])
  assert.equal(prove('void event.target.nodeName;', 'owner', '', '', true, cliPlugins), true)
  const unrelated = (sourceEventRegistry) => ({
    name: 'apple-native',
    instantiate: () => ({
      producers: () => [],
      lower: () => false,
      capabilities: sourceEventRegistry ? { ...noPluginCapabilities, sourceEventRegistry } : noPluginCapabilities
    })
  })
  assert.equal(prove('void event.target.nodeName;', 'owner', '', '', true, [geaPlugin, unrelated()]), false)
  const foreignRealm = unrelated({ role: 'isolated', domain: Symbol('another event registry') })
  assert.equal(prove('void event.target.nodeName;', 'owner', '', '', true, [geaPlugin, foreignRealm]), false)
  assert.equal(prove('unknown(event.currentTarget);', 'document'), true)
  assert.equal(prove('void event.target.nodeName;', 'owner', 'owner.addEventListener(Math.random() ? "scroll" : "wheel", listener);'), true)
  assert.equal(
    prove(
      'void event.target.nodeName;',
      'owner',
      `
    owner.addEventListener("scroll", listener);
    function noLabel() { throw new Error("cannot install"); }
    try { owner.addEventListener(noLabel(), unknown()); } catch {}
  `
    ),
    true
  )
  assert.equal(
    prove(
      'void event.target.nodeName;',
      'owner',
      `
    owner.addEventListener("scroll", listener);
    owner.addEventListener(unknown(), unknown());
  `
    ),
    false
  )
  assert.equal(prove('event.target.type = "hidden";', 'owner', 'owner.addEventListener(unknown(), listener);'), false)
  assert.equal(
    prove(
      'void event.target.nodeName;',
      'owner',
      `
    owner.addEventListener("scroll", listener);
    navigation.addEventListener("navigate", unknown());
  `
    ),
    true
  )
  assert.equal(
    prove(
      'event.target.type = "hidden";',
      'owner',
      `
    const relay = { addEventListener(name, fn) { owner.addEventListener("scroll", fn); } };
    relay.addEventListener("navigate", listener);
  `
    ),
    false
  )
  assert.equal(prove('event.target.type = "hidden";'), false)
  assert.equal(prove('event.target.type = "hidden";', 'owner', 'owner.addEventListener("scroll\\0suffix", listener);'), false)
  assert.equal(prove('event.currentTarget.type = "hidden";'), false)
  assert.equal(prove('unknown(event.target);'), false)
  assert.equal(prove('unknown(event);'), false)
  assert.equal(prove('Object.defineProperty(document.body, "type", {value:"search"});'), false)
  assert.equal(prove('unknown(document.body);'), false)
  assert.equal(prove('const define = Object["defineProperty"]; define(document.body, "type", {value:"search"});'), false)
  assert.equal(
    prove('void event.target.nodeName;', 'owner', '', 'const {addEventListener: register} = owner; register("scroll", listener);'),
    false
  )
  assert.equal(
    prove(
      'void event.target.nodeName;',
      'owner',
      '',
      'const register = Reflect.get(owner, "addEventListener"); register("scroll", listener);'
    ),
    false
  )
  assert.equal(prove('unknown(window.event.target);'), false)
  assert.equal(
    prove('void event.target.nodeName;', 'owner', 'const register = owner.addEventListener; register("scroll", listener);'),
    false
  )
  assert.equal(prove('void event.target.nodeName;', 'owner', '', 'const method = unknown(); void owner[method];'), false)
  assert.equal(prove('void event.target.nodeName;', 'owner', '', 'const element = <div onScroll={() => {}} />; void element;'), false)
  assert.equal(prove('void event.target.nodeName;', 'owner', '', '', false), false)

  const branch = `
    function extract(name, target) {
      if ("submit" === name) {
        const action = () => new FormData(target);
        action();
      }
    }
  `
  const register = (captured) => `
    function register() {
      const label = Math.random() > 0.5 ? "scroll" : "click";
      document.addEventListener(label, dispatch.bind(null, ${captured}), true);
    }
    register();
  `
  assert.equal(prove('extract(name, event.target);', 'document', register('label'), branch), true)
  assert.equal(
    prove('extract(name, event.target);', 'document', register('label'), branch + 'dispatch("submit", { target: owner });'),
    false
  )
  assert.equal(prove('extract(name, event.target);', 'document', register('unknown()'), branch), false)
})

test('native scroll only accepts nonpublishing ambient event snapshot uses', () => {
  const entry = resolve(fixture, 'pseudo-element.js')
  const core = resolve(root, '../core/packages/core')
  const prove = (body) => {
    const result = compile({
      plugins: [geaPlugin],
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const owner = document.body;
        let retained;
        function listen() { ${body} }
        owner.addEventListener("scroll", listen.bind(null));
        owner.scrollTop = 42;
        function editable(node) {
          const name = node && node.nodeName && node.nodeName.toLowerCase();
          return name && ("input" === name && "text" === node.type);
        }
        console.log(editable(owner), editable(document.createElement("input")), editable(window));
      `
        ]
      ])
    })
    return [...result.graph.operations.values()].some(
      (operation) => operation.family === 'property' && operation.nativeReflectedStringRead !== undefined
    )
  }
  assert.equal(
    prove(`
    const priority = window.event;
    if (void 0 !== priority) console.log(priority.type);
    const event = window.event;
    if (event && "popstate" === event.type) retained = event;
  `),
    true
  )
  assert.equal(
    prove(`
    const view = document.defaultView;
    const event = view["event"];
    if (event && "popstate" === event["type"]) retained = event;
  `),
    true
  )
  assert.equal(prove('const event = window.event; if (event && "scroll" === event.type) retained = event;'), false)
  assert.equal(prove('const event = window.event; if (event && "wheel" === event.type) retained = event;'), false)
  assert.equal(prove('const event = window.event; if (event && "popstate" !== event.type) retained = event;'), false)
  assert.equal(prove('let event = window.event; if (event && "popstate" === event.type) retained = event; event = undefined;'), false)
  assert.equal(prove('const event = window.event; if (event) retained = event.target;'), false)
  assert.equal(prove('const {event} = window; retained = event;'), false)
  assert.equal(prove('retained = Reflect.get(window, "event");'), false)
})

test('a native reflected string read requires its reflecting tag and intact receiver properties', () => {
  const entry = resolve(fixture, 'pseudo-element.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (source) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([[entry, `// @ts-nocheck\nexport {};\n${source}`]])
    })
  const tree = (previousExit, shadow = '') => `
    function inspect(node) {
      for (let step = 0; step < 1; step++) {
        switch (node.nodeName) {
          case "DIV": ${previousExit}
          case "LINK": return node.rel.toLowerCase();
        }
      }
      return "";
    }
    const link = document.createElement('link');
    const div = document.createElement('div');
    link.setAttribute('rel', 'StyleSheet');
    ${shadow}
    console.log(inspect(link), inspect(div));
  `
  const reflected = (result) =>
    [...result.graph.operations.values()].some((operation) => operation.family === 'property' && operation.nativeReflectedStringRead)
  const native = run(tree('continue;'))
  assert.ok(native.certificate, JSON.stringify(native.refusals))
  assert.deepEqual(native.loweringBlockers, [])
  assert.deepEqual(native.emissionRefusals, [])
  assert.ok(reflected(native))
  assert.match(native.source, /\.getAttribute\("rel"\)/)
  assert.doesNotMatch(native.source, /Value::box\([^\n]*NodeHandle/)
  const traversal = run(`
    function inspect(container) {
      let next = container.firstChild;
      for (; next;) {
        const node = next;
        next = node.nextSibling;
        switch (node.nodeName) {
          case "DIV": continue;
          case "LINK": return node.rel.toLowerCase();
        }
      }
      return "";
    }
    const root = document.createElement('main');
    root.appendChild(document.createElement('div'));
    const link = document.createElement('link');
    link.setAttribute('rel', 'StyleSheet');
    root.appendChild(link);
    console.log(inspect(root));
  `)
  assert.ok(traversal.certificate, JSON.stringify(traversal.refusals))
  assert.deepEqual(traversal.emissionRefusals, [])
  assert.ok(reflected(traversal))
  assert.ok(
    traversal.irBodies.some((body) =>
      [...body.blocks.values()].some(({ operations }) =>
        operations.some(
          (operation) =>
            operation.kind === 'call' &&
            operation.result?.representation.kind === 'string' &&
            traversal.textOfNode(operation.lineage.split('|').slice(2, 6).join('|')) === 'node.rel.toLowerCase()'
        )
      )
    )
  )
  assert.equal(reflected(run(tree(''))), false)
  assert.equal(reflected(run(tree('continue;', 'Object.defineProperty(link, "rel", {value: "intercepted"});'))), false)
  const foreignSource = `
    function inspect(node) {
      switch (node.nodeName) { case "LINK": return node.rel; }
      return undefined;
    }
    const node = document.createElementNS("http://www.w3.org/2000/svg", "LINK");
    node.setAttribute("rel", "ordinary attribute");
    console.log(inspect(node) === undefined);
  `
  const foreign = run(foreignSource)
  assert.ok(foreign.certificate, JSON.stringify(foreign.refusals))
  const foreignRead = [...foreign.graph.operations.values()].find(
    (operation) => operation.family === 'property' && operation.nativeReflectedStringRead
  )
  assert.equal(foreignRead?.nativeReflectedStringRead.optional, true)
  assert.match(foreign.source, /uri && \*uri == "http:\/\/www\.w3\.org\/1999\/xhtml"/)
  assert.equal(reflected(run(`Object.prototype.rel = 'inherited';\n${foreignSource}`)), false)
  const expando = run(`const div = document.createElement('div'); div.rel = 91;`)
  assert.equal(reflected(expando), false)
  const typed = (before = '', selector = 'node') => `
    function inspect(node, other) {
      const name = ${selector}.nodeName.toLowerCase();
      return name && ("input" === name && "text" === node.type);
    }
    const node = document.createElement('input');
    const foreign = document.createElementNS("http://www.w3.org/2000/svg", "input");
    ${before}
    console.log(inspect(node, foreign), inspect(foreign, node));
  `
  const input = run(typed())
  assert.ok(input.certificate, JSON.stringify(input.refusals))
  assert.deepEqual(input.emissionRefusals, [])
  assert.ok(reflected(input))
  assert.match(input.source, /\.domInputType\(\)/)
  assert.equal(reflected(run(typed('Object.defineProperty(foreign, "type", {value: "text"});'))), false)
  assert.equal(reflected(run(typed('String.prototype.toLowerCase = function () { return "input"; };'))), false)
  assert.equal(reflected(run(typed('', 'other'))), false)
  const mixedFocus = (before = '') => `
    function inspect(node) {
      var name = node && node.nodeName && node.nodeName.toLowerCase();
      return name && ("input" === name && ("text" === node.type || "search" === node.type));
    }
    const node = document.createElement('input');
    const text = document.createTextNode('x');
    ${before}
    console.log(inspect(node), inspect(text), inspect(window), inspect(null));
  `
  const focus = run(mixedFocus())
  assert.ok(focus.certificate, JSON.stringify(focus.refusals))
  assert.deepEqual(focus.loweringBlockers, [])
  assert.deepEqual(focus.emissionRefusals, [])
  const inspectOperations = focus.irBodies
    .filter(({ functionName }) => functionName === 'inspect')
    .flatMap((body) => [...body.blocks.values()].flatMap(({ operations }) => operations))
  const lowerCase = inspectOperations.find(
    (operation) =>
      operation.kind === 'call' && focus.textOfNode(operation.lineage.split('|').slice(2, 6).join('|')) === 'node.nodeName.toLowerCase()'
  )
  assert.equal(lowerCase?.result?.representation.kind, 'string')
  const stores = inspectOperations.filter(
    (operation) => operation.kind === 'binding-write' && operation.lineage.includes('|VariableDeclaration|')
  )
  assert.equal(stores.length, 1)
  const nameCarrier = stores[0].value.representation
  assert.equal(nameCarrier.kind, 'tagged-union')
  assert.deepEqual(nameCarrier.arms.map(({ value }) => value.kind).sort(), ['null', 'string', 'undefined'])
  const reflectedGets = focus.irBodies.flatMap((body) =>
    [...body.blocks.values()].flatMap(({ operations }) =>
      operations.filter((operation) => operation.kind === 'get' && operation.nativeReflectedStringRead)
    )
  )
  assert.equal(reflectedGets.length, 2)
  for (const { receiver, result } of reflectedGets) {
    assert.equal(receiver.representation.kind, 'optional')
    assert.equal(receiver.representation.absence, 'null')
    assert.equal(receiver.representation.payload.kind, 'tagged-union')
    assert.deepEqual(receiver.representation.payload.arms.map(({ value }) => value.protocol).sort(), ['InputElement', 'Node'])
    assert.equal(result.representation.kind, 'optional')
    assert.equal(result.representation.absence, 'undefined')
  }
  assert.equal(reflected(run(mixedFocus('Object.defineProperty(window, "nodeName", {value: "INPUT"});'))), false)
  const localSnapshot = (replacement = 'node.nodeName') => `
    const input = document.createElement('input');
    const foreign = document.createElement('div');
    function inspect(flag) {
      const node = flag ? input : window;
      let name = node.nodeName && node.nodeName.toLowerCase();
      if ("select" === name || ("input" === name && "file" === node.type)) return true;
      else return (name = ${replacement}), !name || "input" !== name.toLowerCase() ||
        ("checkbox" !== node.type && "radio" !== node.type);
    }
    console.log(inspect(true), inspect(false));
  `
  const reflectedCount = (result) =>
    [...result.graph.operations.values()].filter((operation) => operation.family === 'property' && operation.nativeReflectedStringRead)
      .length
  const local = run(localSnapshot())
  assert.ok(local.certificate, JSON.stringify(local.refusals))
  assert.deepEqual(local.emissionRefusals, [])
  assert.equal(reflectedCount(local), 3)
  assert.equal(reflectedCount(run(localSnapshot('foreign.nodeName'))), 1)
  const immutableSnapshot = (replacement = 'node.nodeName') =>
    localSnapshot(replacement)
      .replace(
        `else return (name = ${replacement}), !name || "input" !== name.toLowerCase() ||`,
        `else { const localName = ${replacement}; return !localName || "input" !== localName.toLowerCase() ||`
      )
      .replace('"radio" !== node.type);', '"radio" !== node.type); }')
  const immutable = run(immutableSnapshot())
  assert.ok(immutable.certificate, JSON.stringify(immutable.refusals))
  assert.deepEqual(immutable.emissionRefusals, [])
  assert.equal(reflectedCount(immutable), 3)
  assert.equal(reflectedCount(run(immutableSnapshot('foreign.nodeName'))), 1)
  const nativeMethodObservation = (probe, replacement = '') => `
    const body = document.body;
    const input = document.createElement('input');
    ${replacement}
    ${probe};
    function inspect(node) {
      var name = node && node.nodeName && node.nodeName.toLowerCase();
      return name && ("input" === name && "text" === node.type);
    }
    console.log(inspect(body), inspect(input), inspect(window));
  `
  for (const [member, probe] of [
    ['focus', 'typeof body.focus'],
    ['compareDocumentPosition', 'body.compareDocumentPosition ? body.compareDocumentPosition(body) : 0']
  ]) {
    assert.equal(reflectedCount(run(nativeMethodObservation(probe))), 1)
    assert.equal(
      reflectedCount(
        run(
          nativeMethodObservation(
            probe,
            `Object.defineProperty(body, "${member}", {get() { body.type = "other"; return function () {}; }});`
          )
        )
      ),
      0
    )
  }
  const unavailableMethod = `
    const selection = window.getSelection();
    const observed = () => body;
    try { const range = document.createRange(); selection.extend(observed(), 0); } catch {}
  `
  assert.equal(reflectedCount(run(nativeMethodObservation(unavailableMethod))), 1)
  assert.equal(reflectedCount(run(nativeMethodObservation(unavailableMethod.replace('const range = document.createRange();', '')))), 0)
  assert.equal(
    reflectedCount(
      run(
        nativeMethodObservation(
          unavailableMethod.replace('selection.extend(observed(), 0); } catch {}', '} catch { selection.extend(observed(), 0); }')
        )
      )
    ),
    0
  )
  const rawTag = (before = '', between = '') => `
    function inspect(node) {
      return 1 !== node.nodeType || "INPUT" !== node.nodeName || ${between}"hidden" !== node.type;
    }
    const node = document.createElement('input');
    const foreign = document.createElementNS("http://www.w3.org/2000/svg", "INPUT");
    const nonInput = document.createElement('div');
    node.setAttribute('type', 'hidden');
    ${before}
    console.log(inspect(node), inspect(foreign), inspect(nonInput));
  `
  const rawInput = run(rawTag())
  assert.ok(rawInput.certificate, JSON.stringify(rawInput.refusals))
  assert.deepEqual(rawInput.emissionRefusals, [])
  assert.ok(reflected(rawInput))
  assert.equal(reflected(run(rawTag('Object.defineProperty(node, "nodeName", {value: "DIV"});'))), false)
  assert.equal(reflected(run(rawTag('', '(node = nonInput, false) || '))), false)
  const textOnly = run(`const text = document.createTextNode("x"); console.log(text.type === undefined);`)
  assert.ok(textOnly.certificate, JSON.stringify(textOnly.refusals))
  assert.deepEqual(textOnly.emissionRefusals, [])
  const linkedInput = run(`
    const text = document.createTextNode("x");
    const input = document.createElement('input');
    input.setAttribute("type", "hidden");
    document.body.appendChild(text);
    document.body.appendChild(input);
    const next = text.nextSibling;
    console.log("INPUT" === next.nodeName && "hidden" === next.type);
  `)
  assert.ok(linkedInput.certificate, JSON.stringify(linkedInput.refusals))
  assert.deepEqual(linkedInput.emissionRefusals, [])
  assert.ok(reflected(linkedInput))
  assert.ok(
    [...expando.graph.operations.values()].some((operation) => operation.family === 'property' && operation.nativeDomExtensionWrite)
  )
})

test('native String results and Array length survive erased JavaScript calls and cells', () => {
  const entry = resolve(fixture, 'native-union-text.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    statedModuleSet: true,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      let root = null, cached = null;
      function chooseRoot() { root = Math.random() > .5 ? document.createElement('input') : window; }
      function prefix(index) {
        if (cached) return cached;
        const end = 'value' in root ? root.value : root.textContent;
        return (cached = end.slice(index));
      }
      function Bucket() { this.items = null; }
      function install(bucket, items) { bucket.items = items; }
      function count(bucket) {
        var items = bucket.items;
        if (items === null) return 0;
        let i = 0;
        for (; i < items.length; i++) {}
        return i;
      }
      const bucket = new Bucket();
      install(bucket, [{ value: 3 }]);
      chooseRoot();
      try { console.log(prefix(0), count(bucket), count(new Bucket())); } catch {}
      cached = root = null;
    `
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  const operations = result.irBodies.flatMap((body) => [...body.blocks.values()].flatMap(({ operations }) => operations))
  const sourceOf = (operation) => result.textOfNode(operation.lineage.split('|').slice(2, 6).join('|'))
  for (const expression of ['end.slice(index)', 'prefix(0)']) {
    const operation = operations.find((operation) => operation.kind === 'call' && sourceOf(operation) === expression)
    assert.deepEqual(operation?.result.representation, { kind: 'string' })
  }
  const length = operations.find((operation) => operation.kind === 'get' && sourceOf(operation) === 'items.length')
  assert.deepEqual(length?.result.representation, { kind: 'scalar', domain: 'number' })
  assert.doesNotMatch(result.source, /dynamicToNumber\([^\n]*->length\(\)/)
})

test('a named union Get dispatches across host, closed absent, and ordinary own data arms before a native call', () => {
  const entry = resolve(fixture, 'pseudo-element.js')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const source = `// @ts-nocheck
    export {};
    let order = '';
    class Absent { constructor() { this.payload = 1; } }
    class Present { constructor() { this.nodeType = 7; } }
    const element = document.createElement('p');
    const missing = new Absent();
    const present = new Present();
    function argument() { order += 'argument '; return 'urn:test'; }
    function run(selected) {
      const tagged = selected ? element : present;
      console.log(tagged.nodeType);
      const frame = selected ? element : missing;
      try { frame.ownerDocument.createElementNS(argument(), 'p'); }
      catch { order += 'caught '; }
    }
    run(false);
    run(true);
    console.log(order);`
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', host]
    ]),
    javaScriptSources: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source, /throwGetPropertyOfNullish<void>\(\);[\s\S]*?documentCreateElementNS/)
  assert.match(result.source, /static_cast<double>\(static_cast<int>\([^\n]*nodeType\)\)[^\n]*->nodeType/)
  assert.match(result.source, /documentValue[^\n]*Optional<gea::host::DocumentFacade>\(\)/)
  assert.doesNotMatch(result.source, /nativeDynamicGet[^\n]*ownerDocument/)
  assert.doesNotMatch(result.source, /Value::box\([^\n]*NodeHandle/)
})

// A namespace path's member call renders the host's free function; the path
// itself is never a value, and no logical receiver crosses the call.
test('a private constructor keeps its native and dynamic field arms distinct across the call ABI', () => {
  const entry = resolve(fixture, 'constructor-native-and-dynamic.js')
  const core = resolve(root, '../core/packages/core')
  const pluginOptions = new Map([
    ['gea.native-signature-core-root', core],
    ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
  ])
  const run = (dynamicTag, passSnapshot = false, rebind = false, nativeSource = "document.createElement('p')") => {
    const source = `// @ts-nocheck
      export {};
      function Frame(tag, stored) { this.tag = tag; this.stateNode = stored; }
      function allocate(tag, stored) { return new Frame(tag, stored); }
      function measure(element) { return getComputedStyle(element).position; }
      function read(frame) {
        switch (frame.tag) {
          case 5: {
            ${
              passSnapshot
                ? `let instance = frame.stateNode;
              ${rebind ? 'instance = JSON.parse("{}");' : ''}
              return measure(instance);`
                : 'return measure(frame.stateNode);'
            }
          }
          case 7: return typeof frame.stateNode;
          default: return "";
        }
      }
      function detachChild() {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = '<p></p>';
        return wrapper.removeChild(wrapper.firstChild);
      }
      const element = ${nativeSource};
      console.log(read(allocate(5, element)), read(allocate(${dynamicTag}, JSON.parse("{}"))));`
    return compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions,
      javaScriptSources: true,
      sourceOverlay: new Map([[entry, source]])
    })
  }
  const exact = run(7)
  assert.ok(exact.certificate, JSON.stringify(exact.refusals))
  assert.deepEqual(exact.loweringBlockers, [])
  assert.deepEqual(exact.emissionRefusals, [])
  assert.match(exact.source, /gea::host::getComputedStyle\(/)
  assert.match(
    exact.source,
    /TaggedUnion<[^;\n]*gea::embedded::ui::NodeHandle[^;\n]*gea::Value|TaggedUnion<[^;\n]*gea::Value[^;\n]*gea::embedded::ui::NodeHandle/
  )
  const executableBodies = exact.source
    .split('\n')
    .filter((line) => !line.includes('if (gea_name == "stateNode")'))
    .join('\n')
  assert.doesNotMatch(executableBodies, /Value::box\([^\n]*NodeHandle/)
  assert.equal(run(5).certificate, null)
  const snapshot = run(7, true)
  assert.ok(snapshot.certificate, JSON.stringify(snapshot.refusals))
  assert.match(snapshot.source, /gea::host::getComputedStyle\(/)
  assert.equal(run(5, true).certificate, null)
  assert.equal(run(7, true, true).certificate, null)
  const detached = run(7, true, false, 'detachChild()')
  assert.ok(detached.certificate, JSON.stringify(detached.refusals))
  assert.deepEqual(detached.emissionRefusals, [])
  assert.match(detached.source, /gea::host::getComputedStyle\(/)
  assert.equal(run(5, true, false, 'detachChild()').certificate, null)
})

test('a proven absent native singleton method evaluates arguments and throws into its handler', () => {
  const entry = resolve(fixture, 'absent-native-singleton-call.js')
  const core = resolve(root, '../core/packages/core')
  const source = `// @ts-nocheck
    export {};
    let order = "";
    function argument() { order += "argument "; return 1; }
    const owner = document.body.ownerDocument;
    try {
      owner.unavailableNativeMethod(argument());
      order += "unexpected ";
    } catch {
      order += "caught ";
    } finally {
      order += "finally";
    }
    console.log(order);`
  const check = (program) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([[entry, program]])
    })
  const result = check(source)
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source, /throwNullishInvocation<[^>]+>\("undefined", "function"\)/)
  for (const program of [
    source.replace('    try {', '    owner.unavailableNativeMethod = function () {}; try {'),
    source.replace('unavailableNativeMethod(argument())', 'unavailableNativeMethod?.(argument())'),
    source.replace('unavailableNativeMethod(argument())', 'unavailableNativeMethod(...[argument()])')
  ]) {
    const control = check(program)
    if (program.includes('?.(')) {
      assert.ok(control.source)
      assert.doesNotMatch(control.source, /throwNullishInvocation</)
      assert.match(control.source, /"unexpected "/)
      continue
    }
    if (program.includes('...[argument()]')) {
      assert.match(control.source, /throwNullishInvocation<[^>]+>\("undefined", "function"\)/)
      assert.doesNotMatch(control.source, /"unexpected "/)
      continue
    }
    assert.ok(
      ![...control.graph.operations.values()].some(
        (operation) =>
          operation.family === 'property' &&
          operation.normalResult === 'undefined' &&
          operation.operands.some(
            (operand) => operand.role === 'key' && operand.source.kind === 'constant' && operand.source.text === 'unavailableNativeMethod'
          )
      )
    )
  }
})

test('the native document has no view-transition entry and preserves the catch fallback', () => {
  const entry = resolve(fixture, 'absent-native-singleton-call.js')
  const core = resolve(root, '../core/packages/core')
  const run = (replaceMethod) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          let order = '';
          function argument() { order += 'argument '; return null; }
          const owner = document.body.ownerDocument;
          ${replaceMethod ? 'owner.startViewTransition = function (options) { options.update(); };' : ''}
          try {
            owner.startViewTransition({
              update: function () { order += 'updated '; },
              types: argument()
            });
          } catch {
            order += 'caught ';
          }
          console.log(order);`
        ]
      ])
    })
  const result = run(false)
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  const absentRead = (operation) =>
    operation.family === 'property' &&
    operation.normalResult === 'undefined' &&
    operation.operands.some(
      (operand) => operand.role === 'key' && operand.source.kind === 'constant' && operand.source.text === 'startViewTransition'
    )
  assert.ok([...result.graph.operations.values()].some(absentRead))
  assert.match(result.source, /throwNullishInvocation<[^>]+>\("undefined", "function"\)/)
  assert.ok(![...run(true).graph.operations.values()].some(absentRead))
})

test('a closure captures the completed native owner selection', () => {
  const entry = resolve(fixture, 'absent-native-singleton-call.js')
  const core = resolve(root, '../core/packages/core')
  const run = (after, mixedContainers = true) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        function transition(container) {
          var owner = 9 === container.nodeType ? container : container.ownerDocument;
          ${after}
          try { owner.startViewTransition({ update() { console.log(owner.nodeType); } }); }
          catch { console.log('fallback'); }
        }
        ${mixedContainers ? 'transition(document);' : ''}
        transition(document.createElement('span'));
      `
        ]
      ])
    })
  const absentRead = (operation) =>
    operation.family === 'property' &&
    operation.normalResult === 'undefined' &&
    operation.operands.some(
      (operand) => operand.role === 'key' && operand.source.kind === 'constant' && operand.source.text === 'startViewTransition'
    )
  const supported = run('')
  assert.ok(supported.certificate, JSON.stringify(supported.refusals))
  assert.ok([...supported.graph.operations.values()].some(absentRead))
  const elementOnly = run('', false)
  assert.ok(elementOnly.certificate, JSON.stringify(elementOnly.refusals))
  assert.deepEqual(elementOnly.emissionRefusals, [])
  assert.match(elementOnly.source, /throwNullishInvocation<[^>]+>\("undefined", "function"\)/)
  const replaced = run('(() => { owner = { startViewTransition(options) { options.update(); } }; })();')
  assert.ok(![...replaced.graph.operations.values()].some(absentRead), 'a captured write replaces the original owner')
})

test('a native owner choice excludes only callbacks passed to the absent host method', () => {
  const entry = resolve(fixture, 'absent-native-singleton-call.js')
  const core = resolve(root, '../core/packages/core')
  const run = (setup, write = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          let order = '';
          function before() { order += 'before'; return null; }
          ${setup}
          ${write}
          try {
            const transition = owner.startViewTransition({
              types: before(),
              update: function update() { Promise.allSettled([]); }
            });
            console.log(transition);
          } catch { order += 'caught'; }
          console.log(order);`
        ]
      ])
    })
  const choice = (alternate) => `
    const state = { container: Math.random() > 0.5 ? document : ${alternate} };
    const owner = 9 === state.container.nodeType ? state.container : state.container.ownerDocument;`
  const allSettledRefused = (result) => result.refusals.some(({ key }) => key === 'host-invocation:PromiseConstructor.allSettled')
  const absentRead = (result) =>
    [...result.graph.operations.values()].some(
      (operation) =>
        operation.family === 'property' &&
        operation.normalResult === 'undefined' &&
        operation.operands.some(
          (operand) => operand.role === 'key' && operand.source.kind === 'constant' && operand.source.text === 'startViewTransition'
        )
    )
  for (const native of [
    run(choice("document.createElement('span')")),
    run("const owner = Math.random() > 0.5 ? document : document.createElement('span');")
  ]) {
    assert.ok(native.certificate, JSON.stringify(native.refusals))
    assert.ok(absentRead(native))
    assert.equal(allSettledRefused(native), false)
    assert.match(native.source, /before/)
    assert.match(native.source, /caught/)
    assert.match(native.source, /throwNullishInvocation/)
  }
  const singleton = 'const owner = document.body.ownerDocument;'
  for (const live of [
    run(singleton, 'owner.startViewTransition = (options) => options.update();'),
    run(singleton, 'Object.prototype.startViewTransition = (options) => options.update();'),
    run(choice('{ nodeType: 9, startViewTransition(options) { options.update(); } }'))
  ]) {
    assert.equal(absentRead(live), false)
    assert.equal(live.source, null)
    assert.ok(
      live.refusals.some(({ key }) =>
        ['host-invocation:gea::host::DocumentFacade.startViewTransition', 'host-member-call:PromiseConstructor.allSettled'].includes(key)
      )
    )
  }
})

test('a guarded native Get narrows factory and declared-accessor receiver origins together', () => {
  const entry = resolve(fixture, 'native-guarded-host-accessors.js')
  const core = resolve(root, '../core/packages/core')
  const run = (beforeDrain = '', guarded = true) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          function Root(containerInfo) { this.containerInfo = containerInfo; this.next = null; }
          let head = null, tail = null;
          function enqueue(root) {
            if (tail === null) head = tail = root;
            else if (tail !== root && root.next === null) tail = tail.next = root;
          }
          function drain() {
            let root = head;
            while (root !== null) {
              schedule(root);
              const next = root.next;
              root.next = null;
              root = next;
            }
            head = tail = null;
          }
          function schedule(root) { enter(root.containerInfo); }
          function enter(container) {
            const owner = ${guarded ? '9 === container.nodeType ? container : container.ownerDocument' : 'container.ownerDocument'};
            try {
              const transition = owner.startViewTransition({
                update: function() { getComputedStyle(JSON.parse('{}')); }
              });
              transition.ready.then(() => getComputedStyle(JSON.parse('{}')));
            } catch { console.log('caught'); }
          }
          enqueue(new Root(Math.random() > 0.5 ? document : document.createElement('span')));
          if (Math.random() > 0.5) enqueue(new Root(document.body));
          ${beforeDrain}
          drain();`
        ]
      ])
    })
  const property = (result, key) =>
    [...result.graph.operations.values()].find(
      (operation) =>
        operation.family === 'property' &&
        operation.operands.some((operand) => operand.role === 'key' && operand.source.kind === 'constant' && operand.source.text === key)
    )
  const receiver = (result) => {
    const source = property(result, 'ownerDocument')?.operands.find((operand) => operand.role === 'receiver')?.source
    return source?.kind === 'result' ? result.representations.plan.selected.get(source.result) : null
  }
  const native = run()
  assert.ok(native.source, JSON.stringify(native.refusals))
  assert.equal(receiver(native)?.protocol, 'Element')
  assert.equal(property(native, 'startViewTransition')?.normalResult, 'undefined')
  assert.doesNotMatch(native.source, /gea::host::getComputedStyle\(/)
  assert.notEqual(receiver(run('', false))?.protocol, 'Element')
  for (const other of [
    run('enqueue(new Root({ nodeType: 9, startViewTransition(options) { options.update(); } }));'),
    run('document.startViewTransition = (options) => options.update();')
  ]) {
    assert.notEqual(property(other, 'startViewTransition')?.normalResult, 'undefined')
    assert.ok(other.refusals.some(({ reason }) => reason.includes('for Element@1')))
  }
})

test('a failed native initializer cannot publish later callback sidecar writes', () => {
  const entry = resolve(fixture, 'absent-native-singleton-call.js')
  const core = resolve(root, '../core/packages/core')
  const run = (withLiveWriter) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        function transition(container) {
          const owner = 9 === container.nodeType ? container : container.ownerDocument;
          try {
            const operation = owner.startViewTransition({});
            owner.transitionState = operation;
            operation.ready.then(function () { owner.transitionState = null; });
            operation.finished.finally(function () { owner.transitionState = null; });
          } catch { console.log('fallback'); }
        }
        function read(container) {
          const operation = (9 === container.nodeType ? container : container.ownerDocument).transitionState;
          if (operation != null) console.log(operation.finished);
        }
        const node = document.createElement('span');
        ${withLiveWriter ? 'document.transitionState = 7;' : ''}
        transition(node);
        read(node);
      `
        ]
      ])
    })
  const absentRead = (operation) =>
    operation.family === 'property' &&
    operation.normalResult === 'undefined' &&
    operation.operands.some(
      (operand) => operand.role === 'key' && operand.source.kind === 'constant' && operand.source.text === 'transitionState'
    )
  const completed = run(false)
  assert.ok(completed.certificate, JSON.stringify(completed.refusals))
  assert.ok([...completed.graph.operations.values()].some(absentRead))
  assert.ok(![...run(true).graph.operations.values()].some(absentRead))
})

test('a returning rebind stays in parameter storage but cannot feed a later named store', () => {
  const entry = resolve(fixture, 'native-operators.js')
  const core = resolve(root, '../core/packages/core')
  const run = (exit, payload = 'value', beforeStore = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        class Alternate { constructor() { this.count = 1; } }
        const target = { payload: null };
        function done() { return 7; }
        function receive(value, choice) {
          switch (choice) { case 1: value = new Alternate(); console.log(value.count); ${exit}; }
          ${beforeStore}
          target.payload = ${payload};
        }
        receive(done, Math.random() > 0.5 ? 1 : 0);
        receive('text', 0);
        console.log(target.payload);
      `
        ]
      ])
    })
  const kinds = (carrier) => (carrier?.kind === 'tagged-union' ? carrier.arms.map(({ value }) => value.kind) : [])
  const narrow = (result) => {
    const body = result.irBodies.find(({ functionName }) => functionName === 'receive')
    assert.ok(body)
    assert.ok(kinds(body.abi.parameters[0].value).includes('class-ref'))
    return [...body.blocks.values()]
      .flatMap(({ operations }) => operations)
      .some(
        (operation) =>
          operation.kind === 'convert' &&
          kinds(operation.source.representation).includes('class-ref') &&
          kinds(operation.result.representation).includes('string') &&
          kinds(operation.result.representation).includes('function-value-dispatch') &&
          !kinds(operation.result.representation).includes('class-ref')
      )
  }
  const selected = run('return')
  assert.ok(selected.certificate, JSON.stringify(selected.refusals))
  assert.ok(narrow(selected))
  assert.equal(narrow(run('break')), false)
  assert.equal(narrow(run('return', '/** @type {*} */ (value)')), false)
  assert.equal(narrow(run('return', 'value', 'value = new Alternate();')), false)
})

test('a stock sized Array keeps its indexed element carrier at allocation and relay', () => {
  const entry = resolve(fixture, 'native-operators.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    statedModuleSet: true,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      function sample(items) { console.log(items[0], items[1], items[2]); }
      const owner = Array(3);
      owner[0] = { tag: 'item' };
      owner[1] = 'text';
      sample(owner);
    `
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  const sample = result.irBodies.find(({ functionName }) => functionName === 'sample')
  const carrier = sample?.abi.parameters[0].value
  assert.equal(carrier?.kind, 'array-object')
  const element = carrier.element.kind === 'optional' ? carrier.element.payload : carrier.element
  assert.equal(element.kind, 'tagged-union')
  const arms = element.arms.map(({ value }) => value.kind)
  assert.ok(arms.includes('string'))
  assert.ok(arms.some((kind) => kind === 'record' || kind === 'native-record-ref'))
  assert.ok(!arms.includes('dynamic'))
  const allocation = result.irBodies
    .flatMap(({ blocks }) => [...blocks.values()].flatMap(({ operations }) => operations))
    .find(
      (operation) =>
        operation.kind === 'call' &&
        operation.callee.representation.kind === 'native-handle' &&
        operation.callee.representation.protocol === 'ArrayConstructor'
    )
  assert.deepEqual(allocation?.result?.representation, carrier)
})

test('a closed returned relay keeps its source carrier at the direct target', () => {
  const entry = resolve(fixture, 'native-operators.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    statedModuleSet: true,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      /** @param {number|string} value */
      function target(value) { console.log(value); }
      function make(retained) {
        return function (value) {
          console.log(retained);
          target(value);
        };
      }
      var left = make(false), right = make(true);
      left(3); left('text'); right(4); right('label');
    `
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  const factory = result.irBodies.find(({ functionName }) => functionName === 'make')
  const forward = result.irBodies.find(({ functionName }) => functionName === '')
  const carrier = forward?.abi.parameters[0].value
  assert.equal(carrier?.kind, 'tagged-union')
  assert.deepEqual(carrier.arms.map(({ value }) => value.kind).sort(), ['scalar', 'string'])
  assert.deepEqual(factory?.abi.result.abi.parameters[0].value, carrier)
})

test('a sealed stock queue writer governs execution of its forEach callback', () => {
  const entry = resolve(fixture, 'native-operators.js')
  const core = resolve(root, '../core/packages/core')
  const emittedCallback = (candidate, directWriter) => {
    const result = compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const queue = new Map();
        const node = document.createElement('span');
        function blockedOn() { return ${candidate}; }
        function enqueue() { queue.set('event', 1); }
        function ingress() {
          const blocked = blockedOn();
          if (blocked !== null) ${directWriter ? "queue.set('event', 1);" : 'enqueue();'}
        }
        function replay(value) { console.log(value); }
        function flush() { queue.forEach(replay); }
        node.addEventListener('focusin', ingress);
        node.addEventListener('click', flush);
      `
        ]
      ])
    })
    assert.ok(result.certificate, JSON.stringify(result.refusals))
    const body = result.irBodies.find((body) => body.functionName === 'replay')
    assert.ok(body, 'the allocated callable is still passed to forEach')
    return [...body.blocks.values()].some((block) =>
      (block.instructions ?? block.operations ?? []).some((instruction) => instruction.kind === 'call')
    )
  }
  for (const directWriter of [true, false]) {
    assert.equal(emittedCallback('null', directWriter), false)
    assert.equal(emittedCallback('1', directWriter), true)
  }
})

test('one prefixed key keeps independent writer inventories on a native singleton and its fresh result', () => {
  const entry = resolve(fixture, 'factory-parameter.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    statedModuleSet: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      const marker = '_marker$' + Math.random().toString(36);
      function attach(root) {
        if (!root[marker]) {
          root[marker] = true;
          const owner = 9 === root.nodeType ? root : root.ownerDocument;
          if (owner !== null && !owner[marker]) owner[marker] = true;
        }
      }
      attach(document.createElement('div'));
    `
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  const reads = [...result.graph.operations.values()].filter(
    (op) => op.family === 'property' && op.nativeDomExtensionRead?.prefix === '_marker$'
  )
  assert.equal(reads.length, 2)
  assert.deepEqual(
    reads.map((op) => op.nativeDomExtensionRead.writers.length),
    [1, 1]
  )
  assert.notDeepEqual(reads[0].nativeDomExtensionRead.writers, reads[1].nativeDomExtensionRead.writers)
})

test('a named native node read proves initial absence only while the property is unwritten', () => {
  const entry = resolve(fixture, 'factory-parameter.js')
  const core = resolve(root, '../core/packages/core')
  const compileSource = (key, write) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          const element = document.createElement('div');
          ${write}
          if (element.${key} === undefined) console.log('initial absence');
          else console.log('observable property');
          `
        ]
      ])
    })
  for (const key of ['contentWindow', 'appPrivateField']) {
    const absent = compileSource(key, '')
    assert.ok(absent.certificate, JSON.stringify(absent.refusals))
    assert.doesNotMatch(absent.source, new RegExp(key))
    const written = compileSource(key, `element.${key} = 1;`)
    if (written.source) assert.match(written.source, /observable property/)
    else assert.ok(written.refusals.length || written.emissionRefusals.length)
  }
})

test('a computed DOM sidecar read retains its typed storage and independent absence arm', () => {
  const entry = resolve(fixture, 'index.ts')
  const core = resolve(root, '../core/packages/core')
  const run = (extra, owner = "document.createElement('button')") =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          const node = ${owner};
          const key = '__typed$' + Math.random().toString(36);
          ${extra}
          let before: number | undefined = node[key];
          node[key] = 9;
          let after: number | undefined = node[key];
          console.log(before === undefined ? 0 : before);
          console.log(after === undefined ? 0 : after);`
        ]
      ])
    })
  const native = run('')
  assert.ok(native.certificate, JSON.stringify(native.refusals))
  assert.deepEqual(native.emissionRefusals, [])
  assert.match(native.source, /getOwnNativeProperty<double, gea::NativeFieldLeafPolicy>/)
  assert.match(native.source, /setOwnNativeProperty<gea::NativeFieldLeafPolicy>/)
  assert.doesNotMatch(native.source, /Value::box\([^\n]*NodeHandle/)
  const mixed = run('', "Math.random() > 0.5 ? document.body.ownerDocument : Math.random() > 0.5 ? document.createElement('button') : null")
  assert.ok(mixed.certificate, JSON.stringify(mixed.refusals))
  assert.deepEqual(mixed.emissionRefusals, [])
  assert.match(mixed.source, /\? gea::host::element::getOwnNativeProperty<double,/)
  assert.ok(
    /throwGetPropertyOfNullish[^\n]*\"null\"/.test(mixed.source),
    mixed.source
      .split('\n')
      .filter((line) => /throw|setOwnNativeProperty|getOwnNativeProperty/.test(line))
      .slice(-20)
      .join('\n')
  )
  assert.doesNotMatch(mixed.source, /Value::box\([^\n]*NodeHandle/)
  const intercepted = run('Object.defineProperty(Object.prototype, key, {get() { return 7; }, configurable: true});')
  assert.ok(
    ![...intercepted.graph.operations.values()].some((operation) => operation.family === 'property' && operation.nativeDomExtensionRead)
  )
})

test('a later sealed call guard excludes its whole opaque writer from the DOM sidecar', () => {
  const entry = resolve(fixture, 'index.ts')
  const core = resolve(root, '../core/packages/core')
  const run = (firstReturn = '!1', additionalUse = '', guardedWrite = 'opaqueWrite();') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          const node = document.createElement('button');
          const key = '__guarded$' + Math.random().toString(36);
          var parent = null, active = !1;
          function touch(input) { if (input !== parent) return; active = !0; }
          function start(input) { if (active) parent = input; touch(input); }
          function pop(flag) {
            if (flag) return (console.log('kept first guard'), ${firstReturn});
            if (!active) return (console.log('kept second guard'), !1);
            return !0;
          }
          function opaqueWrite() { node[key] = JSON.parse('1'); }
          start({});
          node[key] = 9;
          const data = node[key];
          if (pop(Math.random() > 0.5)) ${guardedWrite}
          ${additionalUse}
          console.log(data);`
        ]
      ])
    })
  const read = (result) =>
    [...result.graph.operations.values()].find((operation) => operation.family === 'property' && operation.nativeDomExtensionRead)
      ?.nativeDomExtensionRead
  const native = run()
  assert.ok(native.certificate, JSON.stringify(native.refusals))
  assert.ok(read(native)?.abruptWriters?.length)
  assert.match(native.source, /kept first guard/)
  assert.match(native.source, /kept second guard/)
  assert.match(native.source, /getOwnNativeProperty<double, gea::NativeFieldLeafPolicy>/)
  assert.equal(read(run('!0')), undefined)
  assert.equal(read(run('!1', 'const alias = opaqueWrite; alias();')), undefined)
  const localWrites = 'node[key] = 7; else node[key] = 8;'
  const excludedBranch = run('!1', '', localWrites)
  assert.ok(excludedBranch.certificate, JSON.stringify(excludedBranch.refusals))
  assert.equal(read(excludedBranch)?.writers.length, 2)
  assert.equal(read(excludedBranch)?.abruptWriters?.length, 1)
  const possibleBranch = run('!0', '', localWrites)
  assert.ok(possibleBranch.certificate, JSON.stringify(possibleBranch.refusals))
  assert.equal(read(possibleBranch)?.writers.length, 3)
  assert.equal(read(possibleBranch)?.abruptWriters, undefined)
})

test('a computed DOM sidecar Get keeps closed singleton and nullish arms separate', () => {
  const core = resolve(root, '../core/packages/core')
  const run = (mutation, inferred = false, ordinary = false) => {
    const entry = resolve(fixture, inferred ? 'native-set-callback.js' : 'index.ts')
    return compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          const key = '__testNode$' + Math.random().toString(36);
          const node = document.createElement('button');
          node[key] = 81;
          ${
            ordinary === 'constructor'
              ? 'function Plain() { this.untouched = 3; } const plain = new Plain();'
              : 'const plain = { untouched: 3 };'
          }
          const receiver = Math.random() > 0.5 ? node : Math.random() > 0.5 ? window : null;
          ${mutation}
          ${
            inferred
              ? `function read(owner) { ${ordinary ? 'if (Math.random() > 0.5) owner = plain;' : ''} return owner[key]; } const value = read(receiver);`
              : 'const value = receiver[key];'
          }
          console.log(value);`
        ]
      ])
    })
  }
  const mixedReadOf = (result) =>
    [...result.graph.operations.values()].find(
      (operation) => operation.family === 'property' && operation.nativeDomExtensionRead?.absentReceiverTypes?.length
    )
  for (const [inferred, ordinary] of [
    [false, false],
    [true, false],
    [true, 'literal'],
    [true, 'constructor']
  ]) {
    const result = run('', inferred, ordinary)
    assert.ok(result.certificate, JSON.stringify(result.refusals))
    assert.deepEqual(result.loweringBlockers, [])
    assert.deepEqual(result.emissionRefusals, [])
    assert.equal(mixedReadOf(result)?.nativeDomExtensionRead.absentReceiverTypes?.length, 1)
    assert.equal(mixedReadOf(result)?.nativeDomExtensionRead.absentAllocationTypes?.length ?? 0, ordinary ? 1 : 0)
    assert.match(result.source, /getOwnNativeProperty<double,/)
    assert.match(result.source, /throwGetPropertyOfNullish[^\n]*"null"/)
    assert.doesNotMatch(result.source, /Value::box\([^\n]*NodeHandle/)
  }
  for (const mutation of ['window[key] = 82;', 'Object.prototype[key] = 83;', 'receiver[key] = 84;']) {
    const changed = run(mutation)
    assert.equal(mixedReadOf(changed), undefined)
    assert.equal(changed.source, null)
  }
  assert.equal(mixedReadOf(run('plain[key] = 85;', true, 'literal')), undefined)
})

test('a prefixed Delete uses the same native DOM sidecar as Get and Set', () => {
  const entry = resolve(fixture, 'native-set-callback.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    statedModuleSet: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      const key = '__testNode$' + Math.random().toString(36);
      function remove(owner) { return delete owner[key]; }
      const first = document.createElement('button');
      const second = document.createElement('button');
      first[key] = 81;
      second[key] = 82;
      console.log(remove(first), first[key], second[key]);`
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.ok(
    [...result.graph.operations.values()].some(
      (operation) => operation.family === 'property' && operation.internalMethod === 'delete' && operation.nativeDomExtensionDelete
    )
  )
  assert.match(result.source, /deleteOwnNativeProperty\(/)
  assert.doesNotMatch(result.source, /Value::box\([^\n]*NodeHandle/)
})

test('a saved module value and queue deliver native indexed readers', () => {
  const entry = resolve(fixture, 'native-set-callback.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    statedModuleSet: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      const key = '__testNode$' + Math.random().toString(36);
      let first = null, pending = null;
      function enqueue(owner) {
        if (!first) first = owner;
        else if (pending) pending.push(owner);
        else pending = [owner];
      }
      function read(owner) { console.log(owner[key]); }
      function drain() {
        if (!first) return;
        const owner = first;
        const queue = pending;
        first = pending = null;
        read(owner);
        if (queue) for (let i = 0; i < queue.length; i++) read(queue[i]);
      }
      const node = document.createElement('button');
      node[key] = 81;
      enqueue(node);
      enqueue(node);
      enqueue(node);
      drain();`
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source, /getOwnNativeProperty<double,/)
  assert.deepEqual(
    result.source.split('\n').filter((line) => /Value::box\([^\n]*NodeHandle/.test(line)),
    []
  )
})

test('a populated native Set supplies its actual key type to a closed forEach callback', () => {
  const entry = resolve(fixture, 'native-set-callback.js')
  const core = resolve(root, '../core/packages/core')
  const run = (extra = '', exposure = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          const names = new Set(), registry = {}, owner = document.createElement('div');
          function register(name, dependencies) {
            registry[name] = dependencies;
            for (name = 0; name < dependencies.length; name++) names.add(dependencies[name]);
          }
          function consume(name, target) { console.log(name.toUpperCase(), target.nodeType); }
          register('first', ['click', 'keydown']);
          register('second', 'focusin focusout'.split(' '));
          ${extra}
          names.forEach(function forward(name) {
            ${exposure}
            consume(name, owner);
          });
          consume('selectionchange', owner.ownerDocument);`
        ]
      ])
    })
  const keyCarrier = (compiled) => compiled.irBodies?.find((body) => body.functionName === 'forward')?.abi.parameters[0]?.value.kind
  const result = run()
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.equal(keyCarrier(result), 'string')
  assert.equal(result.irBodies?.find((body) => body.functionName === 'consume')?.abi.parameters[0]?.value.kind, 'string')
  for (const rejected of [
    run('names.add(JSON.parse("42"));'),
    run('names.forEach = (callback) => callback(42);'),
    run('', 'globalThis.escapedIterationCallback = forward;')
  ]) {
    assert.notEqual(keyCarrier(rejected), 'string')
  }
})

test('a provider-absent typeof branch does not widen a reachable native return', () => {
  const entry = resolve(fixture, 'native-guarded-return.js')
  const core = resolve(root, '../core/packages/core')
  const run = (mutation = '', otherCaller = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          const element = document.createElement('div');
          ${mutation}
          function getRoot(container) {
            if ('function' === typeof container.getRootNode) {
              const rootNode = container.getRootNode();
              if (9 === rootNode.nodeType || 11 === rootNode.nodeType) return rootNode;
            }
            return 9 === container.nodeType ? container : container.ownerDocument;
          }
          console.log(getRoot(element).nodeType, getRoot(document).nodeType);
          ${otherCaller}`
        ]
      ])
    })
  const rootCarrier = (compiled) => compiled.irBodies?.find((body) => body.functionName === 'getRoot')?.abi.result
  const nativeDocument = (carrier) => carrier?.kind === 'native-handle' && carrier.protocol === 'Document'
  const result = run()
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.ok(nativeDocument(rootCarrier(result)))
  for (const other of [
    run('element.getRootNode = () => document;'),
    run('', 'console.log(getRoot(JSON.parse("{}")));'),
    run('', 'console.log(getRoot({ nodeType: 1, getRootNode() { return { nodeType: 11 }; } }));')
  ]) {
    assert.equal(nativeDocument(rootCarrier(other)), false)
  }
})

test('a native deferred listener keeps its captured registration name paired with delivery', () => {
  const entry = resolve(fixture, 'native-listener-delivery.js')
  const core = resolve(root, '../core/packages/core')
  const run = (registered = 'name', exposure = '', rebind = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          const button = document.createElement('button');
          function extract(name, event) {
            console.log(name === 'submit' && Math.random() > 0 ? 1 : name === 'click' ? 2 : name === 'focusin' ? 3 : 4);
            var enter = name === 'submit' || name === 'pointerover';
            var leave = name === 'mouseout' || name === 'pointerout';
            ${rebind}
            if (enter || leave) console.log('undelivered stored branch');
          }
          function discrete(name, event) { extract(name, event); }
          function register(name) {
            const listener = discrete.bind(null, name);
            button.addEventListener(${registered}, listener, (console.log('registration evaluated'), false));
            ${exposure}
          }
          register(Math.random() < 0.3 ? 'click' : Math.random() < 0.5 ? 'focusin' : 'submit');`
        ]
      ])
    })
  const excludes = (result, name) => {
    const operations = [...result.graph.operations.values()]
    const comparison = operations.find(
      (operation) =>
        operation.family === 'computation' &&
        operation.operator === '===' &&
        operation.operands.some(({ source }) => source.kind === 'constant' && source.text === name)
    )
    const guarded = new Set([comparison?.results[0]?.id])
    for (const operation of operations) {
      if (
        operation.family === 'computation' &&
        operation.operator === '&&' &&
        operation.operands.some(({ source }) => source.kind === 'result' && guarded.has(source.result))
      )
        guarded.add(operation.results[0]?.id)
    }
    return operations.some(
      (operation) =>
        operation.family === 'computation' &&
        operation.form === 'comma' &&
        operation.operands.some(({ source }) => source.kind === 'result' && guarded.has(source.result)) &&
        operation.operands.some(({ source }) => source.kind === 'constant' && source.literal === 'boolean' && source.text === 'false')
    )
  }
  const result = run()
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.equal(excludes(result, 'submit'), true)
  assert.equal(excludes(result, 'click'), false)
  assert.equal(excludes(result, 'focusin'), false)
  assert.match(result.source, /registration evaluated/)
  assert.match(result.source, /addDomEventListener/)
  assert.doesNotMatch(result.source, /undelivered stored branch/)
  const rebound = run('name', '', 'enter = Math.random() > 0.5;')
  assert.ok(rebound.source, JSON.stringify(rebound.refusals))
  assert.match(rebound.source, /undelivered stored branch/)
  assert.equal(excludes(run("'click'"), 'submit'), false)
  assert.equal(excludes(run('(name = "click", name)'), 'submit'), false)
  assert.equal(excludes(run('name', 'globalThis.escaped = listener;'), 'submit'), false)
})

test('a closed native traversal retains receiver storage across private argument relays', () => {
  const core = resolve(root, '../core/packages/core')
  const entry = resolve(fixture, 'native-traversal-relays.js')
  const siblingCount = 8
  const siblingHelpers = Array.from({ length: siblingCount }, (_, index) => `function observe${index}(ignored) {}`).join('\n')
  const siblingCalls = Array.from({ length: siblingCount }, (_, index) => `observe${index}(node);`).join('\n')
  const run = (extra = '') =>
    compile({
      includeIr: true,
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          function writeText(node) {
            const first = node.firstChild;
            if (first) console.log(0);
            node.textContent = "ready";
          }
          function setProperty(node) { writeText(node); }
          ${siblingHelpers}
          function initialize(node) {
            ${siblingCalls}
            setProperty(node);
          }
          function update(node) { setProperty(node); }
          function mount(root, type) {
            const element = root.ownerDocument.createElement(type);
            initialize(element);
            update(element);
          }
          mount(document.body, "button");
          ${extra}`
        ]
      ])
    })
  const carrier = (result, name) => result.irBodies?.find((body) => body.functionName === name)?.abi.parameters[0]?.value.kind
  const native = run()
  for (const name of ['writeText', 'setProperty', 'initialize', 'update']) assert.equal(carrier(native, name), 'native-handle', name)
  const mixed = run('update({firstChild: null, textContent: ""});')
  for (const name of ['writeText', 'setProperty', 'update']) assert.equal(carrier(mixed, name), 'dynamic', name)
})

test('a provider-owned event method leaves an unrelated absent event key closed', () => {
  const entry = resolve(fixture, 'native-event-method-effects.js')
  const core = resolve(root, '../core/packages/core')
  const run = (effect, mutation = '', dispatchPrelude = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          const owner = document.createElement('div');
          function Synthetic(event) { this.nativeEvent = event; }
          function handle(wrapper) { var event = wrapper.nativeEvent; ${effect} }
          ${mutation}
          function dispatch(name, nativeEvent) {
            ${dispatchPrelude}
            handle(new Synthetic(nativeEvent));
            console.log(nativeEvent.relatedTarget);
          }
          owner.addEventListener('click', dispatch.bind(null, 'click'));`
        ]
      ])
    })
  const hasExactAbsence = (result) =>
    [...result.graph.operations.values()].some(
      (operation) =>
        operation.family === 'property' &&
        operation.normalResult === 'undefined' &&
        operation.operands.some(({ role, source }) => role === 'key' && source.kind === 'constant' && source.text === 'relatedTarget')
    )
  const legacyFallback =
    'event && (event.stopPropagation ? event.stopPropagation() : "unknown" !== typeof event.cancelBubble && (event.cancelBubble = true));'
  const scalarReads = `console.log(event.keyCode, event.button, event.pointerId);
    console.log(event.which, event.ctrlKey, event.altKey, event.metaKey, event.defaultPrevented);
    console.log(event.eventPhase, event.bubbles, event.cancelable);
    console.log(event.type, event.deltaX, event.clientX);`
  for (const effect of ['event.stopPropagation();', 'if (event.stopPropagation) console.log(0);', legacyFallback, scalarReads]) {
    const result = run(effect)
    assert.ok(result.certificate, JSON.stringify(result.refusals))
    assert.deepEqual(result.emissionRefusals, [])
    assert.equal(hasExactAbsence(result), true)
    if (effect === scalarReads) {
      const expected = new Map([
        ['keyCode', 'scalar'],
        ['button', 'scalar'],
        ['pointerId', 'scalar'],
        ['which', 'scalar'],
        ['ctrlKey', 'scalar'],
        ['eventPhase', 'scalar'],
        ['bubbles', 'scalar'],
        ['cancelable', 'scalar'],
        ['type', 'string']
      ])
      for (const operation of result.graph.operations.values()) {
        if (operation.family !== 'property' || operation.internalMethod !== 'get') continue
        const key = operation.operands.find(({ role }) => role === 'key')?.source
        if (key?.kind !== 'constant' || !expected.has(key.text)) continue
        assert.equal(result.representations.plan.selected.get(operation.results[0].id)?.kind, expected.get(key.text), key.text)
        expected.delete(key.text)
      }
      assert.equal(expected.size, 0)
    }
    if (effect === legacyFallback) {
      assert.match(result.source, /\.stopPropagation\(\);/)
      assert.doesNotMatch(result.source, /cancelBubble/)
    }
  }
  assert.equal(hasExactAbsence(run('event.stopPropagation();', 'Object.prototype.stopPropagation = () => {};')), false)
  assert.equal(hasExactAbsence(run('event.stopPropagation = () => {}; event.stopPropagation();')), false)
  assert.equal(hasExactAbsence(run('Object.setPrototypeOf(event, { stopPropagation() {} }); event.stopPropagation();')), false)
  assert.equal(hasExactAbsence(run('event.relatedTarget = owner; event.stopPropagation();')), false)
  assert.equal(hasExactAbsence(run('JSON.parse("null")(event); event.stopPropagation();')), false)
  assert.equal(
    hasExactAbsence(run('Object.defineProperty(event, "which", {get() { event.relatedTarget = owner; return 0; }}); ' + scalarReads)),
    false
  )
  assert.equal(hasExactAbsence(run(scalarReads, 'Object.prototype.which = 1;')), false)
  const blocker = 'function find(state) { if (state.active) return {}; return null; }'
  const guardedEscape = (active) =>
    `var blocked = find({active: ${active}}); if (null === blocked) console.log(0); else JSON.parse("null")(nativeEvent);`
  const noReplayEntry = run(scalarReads, blocker, guardedEscape('false'))
  assert.equal(hasExactAbsence(noReplayEntry), true)
  assert.ok(noReplayEntry.source, JSON.stringify(noReplayEntry.refusals))
  assert.equal(hasExactAbsence(run(scalarReads, blocker, guardedEscape('true'))), false)
  assert.equal(hasExactAbsence(run(scalarReads, blocker, guardedEscape('Math.random() > 0.5'))), false)
  assert.equal(hasExactAbsence(run(legacyFallback, 'Object.prototype.stopPropagation = () => {};')), false)
  assert.equal(
    hasExactAbsence(
      run(
        legacyFallback,
        `function replace(tag, event) { event.stopPropagation = () => {}; }
         owner.addEventListener('click', replace.bind(null, 'click'));`
      )
    ),
    false
  )
  assert.equal(
    hasExactAbsence(
      run(
        'var candidate = { stopPropagation: null }; candidate.stopPropagation ? candidate.stopPropagation() : ((candidate = event), (candidate.cancelBubble = true));'
      )
    ),
    false
  )
  const constructorGet = (result) =>
    [...result.graph.operations.values()].find(
      (operation) =>
        operation.family === 'property' &&
        operation.internalMethod === 'get' &&
        operation.operands.some(({ role, source }) => role === 'key' && source.kind === 'constant' && source.text === 'constructor')
    )
  const unavailable = run(
    'try { new event.constructor((console.log("constructor argument"), event.type), event); } catch { console.log("caught"); }' +
      scalarReads
  )
  assert.ok(unavailable.source, JSON.stringify(unavailable.refusals))
  assert.equal(constructorGet(unavailable)?.normalResult, 'undefined')
  const argument = unavailable.source.indexOf('gea::host::console::log(std::string(("constructor argument")))')
  const failedConstruct = unavailable.source.indexOf('>("undefined", "constructor")')
  assert.ok(argument >= 0 && failedConstruct > argument)
  assert.equal(hasExactAbsence(unavailable), true)
  const replaced = run(
    'event.constructor = function Replacement(_, original) { original.keyCode = 99; };' +
      'new event.constructor(event.type, event);' +
      scalarReads
  )
  assert.ok(constructorGet(replaced))
  assert.equal(constructorGet(replaced).normalResult, undefined)
  assert.equal(hasExactAbsence(replaced), false)
})

test('a finite bound DOM listener retains the native click event convention', () => {
  const entry = resolve(fixture, 'native-bound-click.js')
  const core = resolve(root, '../core/packages/core')
  const run = (
    exposure = '',
    mutation = '',
    eventWrite = '',
    alternateNameType = '',
    declareInFirstArm = true,
    listenerBinding = 'const'
  ) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          const owner = document.createElement('div');
          function getTarget(event) {
            ${eventWrite}
            event = event.target || event.srcElement || window;
            event.correspondingUseElement && (event = event.correspondingUseElement);
            return 3 === event.nodeType ? event.parentNode : event;
          }
          function walk(node) {
            for (let parent = node.parentNode; parent; ) {
              node = parent;
              parent = node.parentNode;
            }
          }
          function dispatch(name, container, event) { walk(getTarget(event)); }
          ${alternateNameType ? `/** @param {${alternateNameType}} name */` : ''}
          function discrete(name, container, event) {
            ${alternateNameType ? 'console.log(name); walk(getTarget(event));' : 'dispatch(name, container, event);'}
          }
          function captureName() { console.log('capture before binding'); return 'click'; }
          ${exposure}
          function register() {
            ${declareInFirstArm ? '' : 'var target;'}
            switch (Math.random() > 0.5) {
              case true: ${declareInFirstArm ? 'var' : ''} target = dispatch; break;
              default: target = discrete;
            }
            ${listenerBinding} listener = target.bind(null, ${alternateNameType ? 'captureName()' : "'click'"}, owner);
            owner.addEventListener('click', listener);
          }
          ${mutation}
          register();`
        ]
      ])
    })
  const eventConvention = /bindCallableWithReceiver<void\(gea::framework::events::PointerEvent\), 2>/
  const result = run()
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source, eventConvention)
  assert.match(result.source, /addDomEventListener/)
  assert.doesNotMatch(result.source, /bindCallableWithReceiver<void\(gea::Value\), 2>/)
  const local = run('', '', '', '', true, 'let')
  assert.ok(local.certificate, JSON.stringify(local.refusals))
  assert.deepEqual(local.emissionRefusals, [])
  assert.match(local.source, eventConvention)
  assert.ok(
    [...local.graph.operations.values()].some(
      (operation) => operation.family === 'invocation' && operation.finiteAppliedBindReceiver !== undefined
    )
  )
  const walk = result.irBodies?.find((body) => body.functionName === 'walk')
  assert.ok(walk?.abi)
  const parentReads = [...walk.blocks.values()].flatMap((block) => block.operations.filter((operation) => operation.kind === 'get'))
  assert.equal(parentReads.length, 2)
  assert.ok(parentReads[0].exactAbsentMemberArms?.length)
  assert.equal(parentReads[1].exactAbsentMemberArms, undefined)
  assert.match(JSON.stringify(parentReads[0].receiver.representation), /WindowFacade/)
  assert.doesNotMatch(JSON.stringify(parentReads[1].receiver.representation), /WindowFacade/)
  const hasAbsentSourceElement = (compiled) =>
    [...compiled.graph.operations.values()].some(
      (operation) =>
        operation.family === 'property' &&
        operation.exactLiteralMemberAbsent &&
        operation.operands.some(({ role, source }) => role === 'key' && source.kind === 'constant' && source.text === 'srcElement')
    )
  assert.equal(hasAbsentSourceElement(result), true)
  const target = result.irBodies?.find((body) => body.functionName === 'getTarget')?.abi.result
  assert.ok(target?.kind === 'tagged-union')
  const targetCarriers = JSON.stringify(target)
  assert.match(targetCarriers, /gea::host::WindowFacade/)
  assert.match(targetCarriers, /gea::embedded::ui::NodeHandle/)
  assert.doesNotMatch(targetCarriers, /"kind":"dynamic"/)
  for (const rejected of [
    run('globalThis.escapedHandler = dispatch;'),
    run('', 'owner.addEventListener = function (_, callback) { callback({ target: null }); };')
  ]) {
    assert.doesNotMatch(rejected.source ?? '', eventConvention)
  }
  const ownWrite = run('', '', 'const alias = event; alias.srcElement = owner;')
  assert.equal(hasAbsentSourceElement(ownWrite), false)
  const prototypeWrite = run('', 'Object.prototype.srcElement = owner;')
  assert.equal(hasAbsentSourceElement(prototypeWrite), false)
  const distinctPrefixes = run('', '', '', 'string | number')
  assert.ok(distinctPrefixes.certificate, JSON.stringify(distinctPrefixes.refusals))
  assert.deepEqual(distinctPrefixes.emissionRefusals, [])
  assert.match(distinctPrefixes.source, eventConvention)
  const applied = [...distinctPrefixes.graph.operations.values()].filter(
    (operation) => operation.family === 'invocation' && operation.finiteAppliedBindReceiver !== undefined
  )
  assert.equal(applied.length, 1)
  const outsideDeclaration = run('', '', '', 'string | number', false)
  assert.ok(outsideDeclaration.certificate, JSON.stringify(outsideDeclaration.refusals))
  assert.deepEqual(outsideDeclaration.emissionRefusals, [])
  assert.match(outsideDeclaration.source, eventConvention)
  const registered = distinctPrefixes.irBodies?.find((body) => body.functionName === 'register')
  assert.ok(registered)
  const registrationOps = [...registered.blocks.values()].flatMap((block) => block.operations)
  const bindingIndex = registrationOps.findIndex((operation) => operation.kind === 'bind-callable')
  assert.ok(bindingIndex >= 0)
  const binding = registrationOps[bindingIndex]
  const captured = binding.bound[0]
  assert.ok(captured)
  const captureIndex = registrationOps.findIndex((operation) => operation.result?.id === captured.value)
  assert.ok(captureIndex >= 0 && captureIndex < bindingIndex)
  const incompatible = run('', '', '', 'number')
  assert.ok(!incompatible.certificate)
  const mutableBind = run('', 'Function.prototype.bind = function () { return function () {}; };', '', 'string | number')
  assert.ok(
    ![...mutableBind.graph.operations.values()].some(
      (operation) => operation.family === 'invocation' && operation.finiteAppliedBindReceiver !== undefined
    )
  )
})

test('absent native choices do not supply a traversal argument through their truthy arm', () => {
  const entry = resolve(fixture, 'native-guarded-traversal.js')
  const core = resolve(root, '../core/packages/core')
  const run = (guard, write = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const key = '__testFiber' + Math.random().toString(36);
        const owner = document.createElement('div'), node = document.createElement('button');
        owner.appendChild(node);
        class Marker { constructor() { this.alternate = null; this.child = null; } }
        owner[key] = new Marker();
        function ancestor(cursor) {
          cursor = cursor.previousSibling;
          for (let depth = 0; cursor;) {
            if (8 === cursor.nodeType) {
              const label = cursor.data;
              if (label === 'start') {
                if (depth === 0) return cursor;
                depth--;
              } else if (label === 'end') depth++;
            }
            cursor = cursor.previousSibling;
          }
          return null;
        }
        function walk(cursor) {
          var hit;
          if ((hit = cursor[key])) return hit;
          for (var parent = cursor.parentNode; parent;) {
            if ((hit = parent[key])) {
              parent = hit.alternate;
              if (hit.child !== null || (parent !== null && parent.child !== null))
                for (cursor = ancestor(cursor); cursor !== null;) {
                  if ((parent = cursor[key])) return parent;
                  cursor = ancestor(cursor);
                }
              return hit;
            }
            cursor = parent;
            parent = cursor.parentNode;
          }
          return null;
        }
        function target(event) {
          event = event.target || event.srcElement || window;
          event.correspondingUseElement && (event = event.correspondingUseElement);
          return 3 === event.nodeType ? event.parentNode : event;
        }
        function dispatch(name, container, event) {
          console.log(event.keyCode, event.button, event.pointerId);
          ${write}
          ${guard}
          return walk(target(event));
        }
        function discrete(name, container, event) { return dispatch(name, container, event); }
        function register() {
          switch (Math.random() > 0.5) {
            case true: var listener = dispatch; break;
            default: listener = discrete;
          }
          owner.addEventListener('click', listener.bind(null, 'click', owner));
        }
        register();
      `
        ]
      ])
    })
  const parentReadsOf = (result) => {
    const body = result.irBodies.find((candidate) => candidate.functionName === 'walk')
    return [...body.blocks.values()].flatMap((block) =>
      block.operations.filter(
        (operation) =>
          operation.kind === 'get' &&
          result.textOfNode(operation.lineage.replace(/^result\|op\|/, '').replace(/\|property\|0\|value$/, '')) === 'cursor.parentNode'
      )
    )
  }
  const choices = 'event.relatedTarget || event.fromElement'
  for (const guard of [
    `var peer = ${choices}; if (peer) walk(peer);`,
    `var peer; (peer = ${choices}) && walk(peer);`,
    `var peer; (peer = ${choices}, peer ? walk(peer) : null);`
  ]) {
    const closed = run(guard)
    assert.ok(closed.source, JSON.stringify(closed.refusals))
    const reads = parentReadsOf(closed)
    assert.equal(reads.length, 1)
    assert.ok(reads.every((read) => read.receiver.representation.kind === 'tagged-union'))
  }
  for (const write of ['event.relatedTarget = owner;', 'Object.prototype.relatedTarget = owner;']) {
    const written = run(`var peer = ${choices}; if (peer) walk(peer);`, write)
    const reads = parentReadsOf(written)
    assert.equal(reads.length, 1)
    assert.ok(reads.every((read) => read.receiver.representation.kind === 'dynamic'))
  }
})

test('a native owner lookup keeps a missing queue out of guarded call inputs', () => {
  const entry = resolve(fixture, 'native-guarded-queue.js')
  const core = resolve(root, '../core/packages/core')
  const run = (store = '', defer = false) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const node = document.createElement('button');
        function walk(cursor) {
          for (let parent = cursor.parentNode; parent;) {
            cursor = parent;
            parent = cursor.parentNode;
          }
        }
        ${defer ? 'function later(callback) { callback(); } function launch(queue) { later(() => walk(queue[0])); }' : ''}
        function queue(owner) {
          const pending = (owner.ownerDocument || owner).replayQueue;
          if (null != pending) ${defer ? 'launch(pending);' : 'for (let index = 0; index < pending.length; index++) walk(pending[index]);'}
        }
        ${store}
        walk(node);
        queue(Math.random() > 0.5 ? node : document);
      `
        ]
      ])
    })
  const readsOf = (result) => {
    const body = result.irBodies.find((candidate) => candidate.functionName === 'walk')
    return [...body.blocks.values()].flatMap((block) => block.operations.filter((operation) => operation.kind === 'get'))
  }
  for (const defer of [false, true]) {
    const empty = run('', defer)
    assert.ok(empty.source, JSON.stringify(empty.refusals))
    const reads = readsOf(empty)
    assert.equal(reads.length, 2)
    assert.ok(reads.every((read) => read.receiver.representation.kind === 'native-handle'))
    const written = readsOf(run('document.replayQueue = [node];', defer))
    assert.equal(written.length, 2)
    assert.ok(written.every((read) => read.receiver.representation.kind === 'dynamic'))
  }
  const live = run('/** @param {number} n */ function accept(n) { return n + 1; } console.log(accept("x"));', true)
  assert.equal(live.slotDrift.length, 1)
  assert.equal(live.slotDrift[0].source, 'string')
  assert.equal(live.slotDrift[0].slot, 'scalar(number)')
})

test('a closed zero-length queue contributes no guarded callback arguments', () => {
  const entry = resolve(fixture, 'native-closed-queue-length.js')
  const core = resolve(root, '../core/packages/core')
  const run = (initial = '[]', action = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const node = document.createElement('button');
        const queue = ${initial};
        function walk(cursor) {
          for (let parent = cursor.parentNode; parent;) {
            cursor = parent;
            parent = cursor.parentNode;
          }
        }
        function drain(record) { walk(record.target); }
        class Loader {
          constructor(node) { this.node = node; }
          schedule(target) {
            if (target) {
              const record = { target, busy: false };
              queue.splice(0, 0, record);
              if (queue.length === 1) drain(record);
            }
          }
        }
        function create() { return new Loader(node); }
        function retry() {
          for (; 0 < queue.length && !queue[0].busy;) {
            drain(queue[0]);
            queue.shift();
          }
        }
        walk(node);
        ${action}
        retry();
      `
        ]
      ])
    })
  const keptTest = (result) =>
    [...result.graph.operations.values()].some(
      (operation) =>
        operation.family === 'computation' &&
        operation.form === 'comma' &&
        operation.operands.some(({ source }) => source.kind === 'constant' && source.literal === 'boolean' && source.text === 'false') &&
        result.textOfNode(operation.id.replace(/^op\|/, '').replace(/\|computation\|0$/, '')) === '0 < queue.length'
    )
  const closed = run()
  assert.ok(closed.source, JSON.stringify(closed.refusals))
  const walk = closed.irBodies.find((body) => body.functionName === 'walk')
  const gets = [...walk.blocks.values()].flatMap((block) => block.operations.filter((operation) => operation.kind === 'get'))
  assert.equal(gets.length, 2)
  assert.ok(gets.every((read) => read.receiver.representation.kind === 'native-handle'))
  assert.equal(keptTest(closed), true)
  for (const [initial, action] of [
    ['new Array(1)', ''],
    ['[,]', ''],
    ['[]', 'queue.length = 1;'],
    ['[]', 'const loader = create(); loader.schedule(node);'],
    ['[]', 'const exposed = Loader.prototype; exposed.schedule(node);']
  ]) {
    assert.equal(keptTest(run(initial, action)), false)
  }
})

test('a closed class method with no entry does not widen a private formal relay', () => {
  const entry = resolve(fixture, 'native-unentered-method-relay.js')
  const core = resolve(root, '../core/packages/core')
  const run = (publication = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const node = document.createElement('button');
        function walk(cursor) {
          for (let parent = cursor.parentNode; parent;) {
            cursor = parent;
            parent = cursor.parentNode;
          }
        }
        function relay(other) {
          const value = walk(other);
          return value || other.ownerDocument.body === other;
        }
        class Group {
          constructor(marker) { this.marker = marker; }
          compareDocumentPosition(other) { return relay(other); }
        }
        class Entry {
          constructor(tag, ref) { this.tag = tag; this.ref = ref; }
        }
        function attach(current) {
          const ref = current.ref;
          if (null !== ref) {
            switch (current.tag) {
              case 7: current.marker = new Group(current); break;
            }
            ref(current.marker);
          }
        }
        attach(new Entry(7, null));
        walk(node);
        console.log(node.compareDocumentPosition(node));
        ${publication}
      `
        ]
      ])
    })
  const parentReadsOf = (result) => {
    const body = result.irBodies.find((candidate) => candidate.functionName === 'walk')
    return [...body.blocks.values()].flatMap((block) => block.operations.filter((operation) => operation.kind === 'get'))
  }
  const closed = run()
  assert.ok(closed.source, JSON.stringify(closed.refusals))
  assert.deepEqual(
    parentReadsOf(closed).map((read) => read.receiver.representation.kind),
    ['native-handle', 'native-handle']
  )
  for (const publication of [
    'relay(JSON.parse("null"));',
    'Reflect.apply(Group.prototype.compareDocumentPosition, null, [JSON.parse("null")]);',
    'const kept = Group.prototype.compareDocumentPosition; Group.prototype.compareDocumentPosition = () => false; kept(JSON.parse("null"));'
  ]) {
    const reads = parentReadsOf(run(publication))
    assert.deepEqual(
      reads.map((read) => read.receiver.representation.kind),
      ['dynamic', 'dynamic']
    )
  }
})

test('a nominal traversal rebind keeps the exact native sidecar payload carrier', () => {
  const entry = resolve(fixture, 'native-sidecar-work-cursor.js')
  const core = resolve(root, '../core/packages/core')
  const run = (withMutation = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const key = "privateCursor" + Math.random().toString(36);
        const host = document.createElement('div');
        function Work(tag) { this.tag = tag; this.parent = null; this.sibling = null; }
        var current = null;
        function finish(work) {
          switch (work.tag) {
            case 5: {
              const button = document.createElement('button');
              button[key] = work;
              host.appendChild(button);
            }
          }
        }
        function complete(unit) {
          var cursor = unit;
          do {
            unit = cursor.parent;
            finish(cursor);
            cursor = cursor.sibling;
            if (cursor !== null) return;
            current = cursor = unit;
          } while (cursor !== null);
        }
        function begin() { if (current !== null) complete(current); }
        current = new Work(5);
        ${withMutation}
        begin();
        const child = host.firstChild;
        if (child) {
          const stored = child[key];
          if (stored) console.log(stored.tag);
        }
      `
        ]
      ])
    })
  const sidecar = (result) =>
    [...result.graph.operations.values()].find((operation) => operation.family === 'property' && operation.nativeDomExtensionRead)
  const exact = run()
  assert.ok(exact.source, JSON.stringify(exact.refusals))
  const writeParameter = exact.irBodies.find((body) => body.functionName === 'finish').abi.parameters[0].value
  assert.equal(writeParameter.kind, 'native-record-ref')
  assert.equal(writeParameter.ownership, 'shared-refcount')
  assert.doesNotMatch(exact.source, /Value::box\([^\n]*NodeHandle/)
  assert.equal(sidecar(exact)?.nativeDomExtensionRead.prefix, 'privateCursor')
  for (const mutation of [
    'current.parent = JSON.parse("null");',
    'current.parent = { tag: 5, parent: null, sibling: null };',
    'delete current.parent;'
  ]) {
    const changed = run(mutation)
    assert.equal(sidecar(changed), undefined)
  }
})

test('a finite native listener capture preserves receiver identity through direct relays', () => {
  const entry = resolve(fixture, 'native-identity-relay.js')
  const core = resolve(root, '../core/packages/core')
  const run = (extra = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const owner = document.createElement('button');
        const payload = { data: { node: owner } };
        function compare(target) {
          const expected = payload.data.node;
          console.log(expected === target);
        }
        function dispatch(target, event) {
          compare(target);
        }
        function elevated(target, event) {
          dispatch(target, event);
        }
        function register(target) {
          switch (Math.random() > 0.5 ? 2 : 1) {
            case 2: var handler = elevated; break;
            default: handler = dispatch;
          }
          owner.addEventListener('click', handler.bind(null, target));
        }
        const values = [];
        values.push(owner);
        values.push(document);
        register(values[Math.random() > 0.5 ? 0 : 1]);
        ${extra}
      `
        ]
      ])
    })
  const carrierOf = (result, name) => result.irBodies.find((body) => body.functionName === name).abi.parameters[0].value
  const leaves = (carrier) =>
    carrier.kind === 'optional'
      ? leaves(carrier.payload)
      : carrier.kind === 'tagged-union'
        ? carrier.arms.flatMap(({ value }) => leaves(value))
        : [carrier]
  const exact = run()
  assert.ok(exact.certificate, JSON.stringify(exact.refusals))
  assert.deepEqual(exact.emissionRefusals, [])
  for (const name of ['compare', 'dispatch', 'elevated']) {
    const arms = leaves(carrierOf(exact, name))
    assert.ok(arms.every(({ kind }) => kind === 'native-handle'))
    assert.deepEqual(arms.map(({ protocol }) => protocol).sort(), ['ButtonElement', 'Document'])
  }
  assert.doesNotMatch(exact.source, /Value::box\([^\n]*static_cast<gea::embedded::ui::NodeHandle>/)
  assert.ok(leaves(carrierOf(run('compare({ data: { node: owner } });'), 'compare')).some(({ kind }) => kind === 'record'))
  assert.equal(carrierOf(run('JSON.parse("null")(dispatch);'), 'compare').kind, 'dynamic')
})

test('a linked traversal projects its rebinding without changing the native entry carrier', () => {
  const entry = resolve(fixture, 'native-link-traversal.js')
  const core = resolve(root, '../core/packages/core')
  const run = (rebind = '', propertyWrite = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          function walk(cursor) {
            for (let parent = cursor.parentNode; parent;) {
              cursor = parent;
              ${rebind}
              parent = cursor.parentNode;
            }
          }
          const node = document.createElement('button');
          const owner = document.createElement('div');
          owner.appendChild(node);
          walk(node);
          const mixed = Math.random() > 0.5 ? node : window;
          ${propertyWrite}
          walk(mixed);`
        ]
      ])
    })
  const absentArmsOf = (result) =>
    [...result.graph.operations.values()].filter(
      (operation) =>
        operation.family === 'property' &&
        operation.exactAbsentMemberArms?.length &&
        operation.operands.some(({ role, source }) => role === 'key' && source.kind === 'constant' && source.text === 'parentNode')
    )
  const exact = run()
  assert.ok(exact.certificate, JSON.stringify(exact.refusals))
  assert.deepEqual(exact.loweringBlockers, [])
  assert.deepEqual(exact.emissionRefusals, [])
  assert.equal(absentArmsOf(exact).length, 1)
  assert.match(exact.source, /parentHandle\(\)/)
  assert.doesNotMatch(exact.source, /Value::box\([^\n]*NodeHandle/)

  const changed = run('if (Math.random() > 0.5) cursor = window;')
  assert.ok(changed.certificate, JSON.stringify(changed.refusals))
  assert.deepEqual(changed.emissionRefusals, [])
  assert.equal(absentArmsOf(changed).length, 2)

  assert.equal(absentArmsOf(run('cursor = { parentNode: null };')).length, 0)
  assert.equal(absentArmsOf(run('', 'window.parentNode = node;')).length, 0)
})

test('a same-tag clone carries its selected native container holder through a saved read', () => {
  const entry = resolve(fixture, 'selected-native-container.js')
  const core = resolve(root, '../core/packages/core')
  const run = (store, read, overwrite = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          function Root(container) { this.containerInfo = container; }
          function Item(tag) { this.tag = tag; this.state = this.link = null; }
          function create(tag) { return new Item(tag); }
          function install(item, payload) { item.state = payload; }
          const element = document.createElement('div');
          element.appendChild(document.createElement('button'));
          const first = new Item(1);
          const alternate = new Item(2);
          install(first, new Root(element));
          install(alternate, element);
          function clone(item) {
            var other;
            (other = create(item.tag)), ${store};
            return other;
          }
          function inspect(item) {
            switch (item.tag) {
              case 1: {
                ${read !== 'item.state' ? 'var saved = item.state;' : ''}
                ${overwrite}
                console.log(!!${read}.containerInfo.firstChild);
                return;
              }
              default: return null;
            }
          }
          inspect(clone(Math.random() > 0.5 ? first : alternate));`
        ]
      ])
    })
  for (const read of ['item.state', 'saved']) {
    const result = run('(other.state = item.state)', read)
    assert.ok(result.certificate, JSON.stringify(result.refusals))
    assert.deepEqual(result.loweringBlockers, [])
    assert.deepEqual(result.emissionRefusals, [])
    assert.match(result.source, /firstChildHandle\(\)/)
    assert.doesNotMatch(result.source, /Value::box\([^\n]*NodeHandle/)
  }
  for (const result of [
    run('(other.state = alternate.state)', 'saved'),
    run('(item.tag = 2), (other.state = item.state)', 'saved'),
    run('(other.state = item.state)', 'saved', 'saved = element;')
  ]) {
    assert.doesNotMatch(result.source ?? '', /firstChildHandle\(\)/)
  }
})

test('a named DOM sidecar getter retains its exact writer and native identity', () => {
  const entry = resolve(fixture, 'native-exact-named-slot.ts')
  const core = resolve(root, '../core/packages/core')
  const run = (competing = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
      export {};
      class Cell { constructor(readonly value: number) {} }
      const owner = document.createElement('button');
      const alias = owner;
      const held = new Cell(17);
      const before = alias.attachments;
      owner.attachments = held;
      ${competing}
      const after = alias.attachments;
      console.log(before === undefined, after === held);
    `
        ]
      ])
    })
  const receipts = (result) =>
    [...result.graph.operations.values()].filter(
      (operation) => operation.family === 'property' && operation.nativeDomExtensionRead?.exactKey === 'attachments'
    )
  const typed = run()
  assert.ok(typed.source, JSON.stringify(typed.refusals))
  assert.equal(receipts(typed).length, 2)
  assert.ok(receipts(typed).every((operation) => operation.nativeDomExtensionRead.writers.length === 1))
  assert.match(typed.source, /getOwnNativeProperty</)
  assert.doesNotMatch(typed.source, /Value::box\([^\n]*NodeHandle/)
  assert.equal(receipts(run('Object.defineProperty(owner, "attachments", { get() { return 0; } });')).length, 0)
})

test('a named DOM sidecar with only a proved inactive writer reads undefined', () => {
  const entry = resolve(fixture, 'native-absent-named-sidecar.ts')
  const core = resolve(root, '../core/packages/core')
  const run = (active, replacement = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
      export {};
      const owner = document.createElement('button');
      var parent = null, active = !1;
      function touch(input) { if (input !== parent) return; active = !0; }
      function start(input) { if (active) parent = input; touch(input); }
      function shouldWrite(flag) {
        if (flag) return (console.log('evaluated guard'), ${active});
        if (!active) return !1;
        return !0;
      }
      start({});
      if (shouldWrite(Math.random() > 0.5)) owner.attachments = 3;
      ${replacement}
      function read(receiver: import("${resolve(core, 'index.d.ts')}").ButtonElement | undefined) {
        return receiver.attachments;
      }
      try { console.log(read(Math.random() < 0.1 ? undefined : owner) === undefined); }
      catch { console.log("nullish access"); }
    `
        ]
      ])
    })
  const receipt = (result) =>
    [...result.graph.operations.values()].find(
      (operation) => operation.family === 'property' && operation.nativeDomExtensionRead?.exactKey === 'attachments'
    )?.nativeDomExtensionRead
  const absent = run('false')
  assert.ok(absent.source, JSON.stringify(absent.refusals))
  assert.equal(receipt(absent)?.writers.length, 0)
  assert.equal(receipt(absent)?.abruptWriters.length, 1)
  assert.match(absent.source, /evaluated guard/)
  assert.match(absent.source, /throwGetPropertyOfNullish<gea::Undefined>\("undefined"\)/)
  assert.doesNotMatch(absent.source, /getOwnNativeProperty</)
  assert.equal(receipt(run('true'))?.writers.length, 1)
  assert.equal(receipt(run('false', 'Object.defineProperty(owner, "attachments", { get() { return 9; } });')), undefined)
})

test('a direct native method retains its receiver through a nested conditional', () => {
  const entry = resolve(fixture, 'native-conditional-method.js')
  const core = resolve(root, '../core/packages/core')
  const receiver = "9 === root.nodeType ? root.body : 'HTML' === root.nodeName ? root.ownerDocument.body : root"
  const run = (change = '', choice = receiver) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `
      export {};
      function remove(root, child) {
        console.log((${choice}).removeChild(child) === child);
      }
      const container = document.createElement('div');
      const child = document.createElement('button');
      container.appendChild(child);
      ${change}
      remove(Math.random() > 0.5 ? document.createElement('button') : container, child);
    `
        ]
      ])
    })
  const lookup = (result) =>
    [...result.graph.operations.values()].find(
      (operation) =>
        operation.family === 'property' &&
        operation.operands.some(({ role, source }) => role === 'key' && source.kind === 'constant' && source.text === 'removeChild')
    )
  const native = run()
  assert.deepEqual(native.refusals, [])
  assert.equal(lookup(native)?.nativeUnchangedHostMethod, true)
  assert.equal(native.graph.structuralTypes.get(lookup(native)?.results[0]?.type)?.shape.kind, 'signature')
  assert.match(native.source, /\.removeChild\(gea_arg_/)
  const nullable = run('', 'Math.random() > 0.1 ? root : document.body.firstChild')
  assert.deepEqual(nullable.refusals, [])
  assert.equal(lookup(nullable)?.nativeUnchangedHostMethod, true)
  assert.equal(nullable.graph.structuralTypes.get(lookup(nullable)?.results[0]?.type)?.shape.kind, 'signature')
  assert.match(nullable.source, /throwGetPropertyOfNullish/)
  assert.notEqual(lookup(run('container.removeChild = () => child;'))?.nativeUnchangedHostMethod, true)
  assert.notEqual(lookup(run('Object.getPrototypeOf(container).removeChild = () => child;'))?.nativeUnchangedHostMethod, true)
  assert.notEqual(lookup(run('remove({ nodeType: 1, removeChild() {} }, child);'))?.nativeUnchangedHostMethod, true)
})

test('a guarded native field projects a checked native method argument without changing its storage', () => {
  const entry = resolve(fixture, 'native-guarded-method-argument.js')
  const core = resolve(root, '../core/packages/core')
  const run = (foreign = 'console.log(frame.state.ordinary)') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `
      export {};
      function Frame(tag) { this.tag = tag; this.state = null }
      function allocate(tag) { return new Frame(tag) }
      const container = document.createElement('div');
      const child = document.createElement('button');
      container.appendChild(child);
      function initialize(frame) {
        switch (frame.tag) {
          case 5: frame.state = Math.random() > 0.5 ? child : container.firstChild; break;
          case 3: frame.state = {ordinary: true}; break;
        }
      }
      function invoke(frame) {
        switch (frame.tag) {
          case 5: container.removeChild(frame.state); break;
          case 3: ${foreign}; break;
        }
      }
      const host = allocate(5), ordinary = allocate(3);
      initialize(host); initialize(ordinary); invoke(host); invoke(ordinary);
    `
        ]
      ])
    })
  const valid = run()
  assert.deepEqual(valid.refusals, [])
  assert.match(valid.source, /\.removeChild\(\(\[\]\(const gea::Optional<[^>]+>& gea_host_argument\)/)
  assert.match(valid.source, /host method argument requires a native object/)
  assert.match(valid.source, /->ordinary/)
  assert.ok(
    run('container.removeChild(frame.state)').refusals.some(
      (row) => row.stage === 'certify' && row.key.endsWith('.removeChild') && row.reason.includes('no checked native')
    )
  )
})

test('a private event registration dispatches to each native provider without boxing the receiver', () => {
  const entry = resolve(fixture, 'native-event-registration.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    statedModuleSet: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      const element = document.createElement('button');
      function listener() { console.log('event'); }
      function register(target) {
        target.addEventListener('click', listener, true);
        target.addEventListener('wheel', listener, { passive: true });
      }
      function relay(target) { register(target); }
      relay(element);
      relay(document);
      relay(element.firstChild);
      relay(undefined);
    `
      ]
    ])
  })
  assert.deepEqual(result.refusals, [])
  const dispatch = result.source.split('\n').find((line) => line.includes('gea_host_receiver') && line.includes('addDomEventListener'))
  assert.match(dispatch, /Document::instance\(\)\.addEventListener/)
  assert.match(dispatch, /throwGetPropertyOfNullish<void>/)
  assert.doesNotMatch(result.source, /literalPropertyGet<"addEventListener">/)
})

test('DOM mutations accept native node unions and text factories coerce their inputs', () => {
  const entry = resolve(fixture, 'native-dom-mutation-arguments.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      const parent = document.createElement('div');
      const anchor = document.createElement('button');
      const text = document.createTextNode(Math.random() > 0.5 ? 7 : 'text');
      const child = Math.random() > 0.5 ? text : anchor;
      const reference = Math.random() > 0.5 ? anchor : null;
      parent.appendChild(child);
      parent.insertBefore(text, reference);
      const candidate = Math.random() > 0.5 ? text : { nodeType: 3 };
      try { parent.insertBefore(candidate, null); } catch {}
      console.log(parent.lastChild === text);
      child.textContent = Math.random() > 0.5 ? 'updated' : null;
    `
      ]
    ])
  })
  assert.deepEqual(result.diagnostics.diagnostics, [])
  assert.deepEqual(result.refusals, [])
  assert.match(result.source, /\.createText\(/)
  assert.match(result.source, /\.insertBefore\(/)
  assert.match(result.source, /host method argument requires a native object/)
  assert.match(result.source, /\.lastChildHandle\(/)
  assert.match(result.source, /inline void domSetTextContent\(/)
  assert.match(result.source, /gea_ir::domSetTextContent\([^;]+\);/)
})

test('a guarded native field snapshot carries its receiver into a direct method call', () => {
  const entry = resolve(fixture, 'native-guarded-field-snapshot.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    sourceOverlay: new Map([
      [
        entry,
        `
      export {};
      function Frame(tag, kind) { this.tag = tag; this.kind = kind; this.state = null }
      function allocate(tag, kind) { return new Frame(tag, kind) }
      function initialize(frame) {
        switch (frame.tag) {
          case 5: frame.state = document.createElement('button'); break;
          case 3: frame.state = {ordinary: true}; break;
        }
      }
      function invoke(frame) {
        var kind = frame.kind, instance = frame.state;
        try {
          switch (kind) { case 'button': Math.random() > 0.1 && instance.focus(); break; }
        } catch { console.log('caught'); }
      }
      function dispatch(frame) { switch (frame.tag) { case 5: invoke(frame); } }
      const host = allocate(5, 'button'), ordinary = allocate(3, 'button');
      initialize(host); initialize(ordinary); dispatch(host); dispatch(ordinary);
    `
      ]
    ])
  })
  assert.deepEqual(result.refusals, [])
  assert.match(result.source, /\.focus\(\)/)
})

test('a proved named guard keeps its Get and skips a native method call', () => {
  const entry = resolve(fixture, 'native-method-property-guard.js')
  const core = resolve(root, '../core/packages/core')
  const run = (props, change = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `
      export {};
      function mount(props, receiver) {
        try { props.enabled && receiver.focus(); }
        catch { console.log('guard threw'); }
      }
      const props = ${props};
      const target = document.createElement('button');
      console.log(props.marker);
      ${change}
      mount(props, target);
      mount(null, target);
    `
        ]
      ])
    })
  const condition = (result) => {
    const graph = result.graph
    const logical = [...graph.operations.values()].find((operation) => operation.family === 'computation' && operation.form === 'logical')
    const source = logical?.operands.find(({ role }) => role === 'condition')?.source
    const guard = source?.kind === 'result' ? graph.operations.get(graph.results.get(source.result)) : null
    return guard?.operands[1]?.source.text
  }
  const inactive = run('{marker:1}')
  assert.deepEqual(inactive.refusals, [])
  assert.equal(condition(inactive), 'false')
  assert.match(inactive.source, /throwGetPropertyOfNullish/)
  assert.doesNotMatch(inactive.source, /\.focus\(\)/)
  const active = run('{marker:1,enabled:true}')
  assert.equal(condition(active), 'true')
  assert.match(active.source, /\.focus\(\)/)
  assert.notEqual(condition(run('{marker:1}', 'Object.defineProperty(props,"enabled",{get(){return Math.random()>0.5}});')), 'false')
})

test('a named DOM sidecar keeps its typed collection through a native receiver union', () => {
  const entry = resolve(fixture, 'native-exact-named-union-slot.ts')
  const core = resolve(root, '../core/packages/core')
  const run = (foreign = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      includeIr: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
      import type {Node as NativeNode, ButtonElement} from '${resolve(core, 'index.d.ts')}';
      class Cell { constructor(readonly field: number) {} }
      const held = new Set<Cell>();
      const cell = new Cell(17);
      function install(owner: NativeNode | ButtonElement | undefined) {
        owner.attachments = held;
        owner.attachments.add(cell);
        owner.attachments.delete(cell);
      }
      install(Math.random() > 0.1 ? document.createElement('button') : document.body.firstChild ?? undefined);
      ${foreign}
    `
        ]
      ])
    })
  const receipts = (result) =>
    [...result.graph.operations.values()].filter(
      (operation) => operation.family === 'property' && operation.nativeDomExtensionRead?.exactKey === 'attachments'
    )
  const typed = run()
  assert.ok(typed.source, JSON.stringify(typed.refusals))
  assert.equal(receipts(typed).length, 2)
  const install = typed.irBodies.find(({ functionName }) => functionName === 'install')
  const store = [...install.blocks.values()].flatMap(({ operations }) => operations).find(({ kind }) => kind === 'set')
  assert.equal(store.receiver.representation.kind, 'optional')
  assert.equal(store.receiver.representation.payload.kind, 'tagged-union')
  assert.equal(store.nativeDomExtensionWrite, true)
  assert.equal(store.ordinaryObjectDataWriteAbsent, true)
  assert.match(typed.source, /->remove\(/)
  assert.doesNotMatch(typed.source, /Set<gea::Value>|Value::box\([^\n]*Cell/)
  assert.equal(receipts(run('install({ attachments: 0 });')).length, 0)
})

test('a named DOM sidecar Set selects its source-proven arm of existing union storage', () => {
  const entry = resolve(fixture, 'native-exact-named-union-slot.js')
  const core = resolve(root, '../core/packages/core')
  const run = (foreignTag, before = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `export {};
          const node = document.createElement('span');
          ${before}
          function install(value, tag) {
            switch (tag) { case 1: value.extra = 2; }
          }
          install(node, 1);
          install({ other: 0 }, ${foreignTag});`
        ]
      ])
    })
  const store = (result) =>
    [...result.graph.operations.values()].find(
      (operation) =>
        operation.family === 'property' &&
        operation.internalMethod === 'set' &&
        operation.operands.some(({ role, source }) => role === 'key' && source.kind === 'constant' && source.text === 'extra')
    )
  const selected = run(2)
  assert.ok(selected.source, JSON.stringify(selected.refusals))
  assert.equal(store(selected)?.nativeDomExtensionWrite, true)
  assert.deepEqual(selected.refusals, [])
  assert.equal(store(run(1))?.nativeDomExtensionWrite, undefined)
  assert.equal(
    store(run(2, 'Object.defineProperty(Object.prototype, "extra", { set(value) { console.log(value) } });'))?.nativeDomExtensionWrite,
    undefined
  )
})

test('a bare Set stored in a named native sidecar retains typed and nullish keys', () => {
  const entry = resolve(fixture, 'native-sidecar-bare-set.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    includeIr: true,
    statedModuleSet: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      class Cell {}
      const owner = document.createElement('button');
      if (owner.attachments == null) owner.attachments = new Set();
      owner.attachments.add(new Cell());
      owner.attachments.add(null);
      owner.attachments.add(undefined);
      owner.attachments.delete(undefined);
    `
      ]
    ])
  })
  assert.ok(result.source, JSON.stringify(result.refusals))
  assert.match(result.source, /->remove\(/)
  assert.doesNotMatch(result.source, /Set<gea::Value>|Value::box\([^\n]*Cell/)
})

test('a named DOM sidecar authenticates the writer key across function bodies', () => {
  const entry = resolve(fixture, 'native-sidecar-bare-set.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    statedModuleSet: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      function Item(value) { this.value = value; }
      function add(owner, item) {
        null == owner.attachments && (owner.attachments = new Set());
        owner.attachments.add(item);
      }
      function remove(owner, item) {
        3 !== owner.nodeType && null != owner.attachments && owner.attachments.delete(item);
      }
      const button = document.createElement('button');
      const text = document.createTextNode('test');
      const item = new Item(7);
      const selected = Math.random() > .5 ? button : text;
      add(selected, item);
      remove(selected, item);
    `
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source, /->remove\(/)
  assert.doesNotMatch(result.source, /Set<gea::Value>/)
})

test('a heterogeneous DOM sidecar read retains Fiber identity and both nullish arms', () => {
  const entry = resolve(fixture, 'index.ts')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      class Cell { constructor(readonly value: number) {} }
      const node = document.createElement('button');
      const alias = node;
      const key = '__cell$' + Math.random().toString(36);
      const cell = new Cell(17);
      function put(value: Cell | null | undefined) { node[key] = value; }
      const absent = alias[key];
      node[key] = cell;
      const cached = alias[key];
      put(null);
      const nil = alias[key];
      put(undefined);
      const missingValue = alias[key];
      put(cell);
      const restored = alias[key];
      console.log(absent === undefined, cached === cell, nil === null, missingValue === undefined, restored === cached);
    `
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  const reads = [...result.graph.operations.values()].filter(
    (operation) => operation.family === 'property' && operation.nativeDomExtensionRead
  )
  assert.equal(reads.length, 5)
  assert.doesNotMatch(result.source, /Value::box\([^\n]*NodeHandle/)
})

test('a mixed constructor payload keeps the original props and its sidecar listener', () => {
  const entry = resolve(fixture, 'native-operators.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
        export {};
        function create(config) {
          const props = { children: 0 };
          for (const key in config) if (Object.hasOwn(config, key)) props[key] = config[key];
          return { props };
        }
        function Frame(kind, payload) { this.kind = kind; this.payload = payload; }
        function make(kind, payload) {
          if (kind === 29) payload = new Error('invalid');
          return new Frame(kind, payload);
        }
        function reconcile(element) { return make(5, element.props); }
        function memo(element) { return make(14, element.props); }
        const config = { listener: () => 42 };
        const element = create(config);
        const frame = reconcile(element);
        const memoized = memo({ props: { other: 3 } });
        if (frame.kind === 5) console.log(frame.payload === element.props, frame.payload.listener === config.listener);
        console.log(memoized.kind, make(29, null).kind);
        `
      ]
    ])
  })
  assert.ok(result.source, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source, /->payload[^\n]*\.get<\d+>\(\) == \([^\n]*->props\)/)
  assert.match(result.source, /nativeDynamicGet\([^\n]*\.get<\d+>\(\), gea::literalPropertyKey<"listener">\(\)/)
  assert.match(result.source, /strictEqualsCallable\([^\n]*->listener\)/)
})

test('a later callback stays unentered after a native initializer that always throws', () => {
  const entry = resolve(fixture, 'index.ts')
  const core = resolve(root, '../core/packages/core')
  const run = (replaceMethod, catchBeforePublication = false) => {
    const initializer = 'const transition: any = owner.startViewTransition(before());'
    return compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          let order = '';
          function before() { order += 'before '; return null; }
          function publish(callback) { callback(); }
          const owner = document.body.ownerDocument;
          ${replaceMethod ? 'owner.startViewTransition = () => ({ready:null});' : ''}
          function enter() {
            ${catchBeforePublication ? `try { ${initializer} } catch {}` : initializer}
            publish(function scopedCallback() { console.log(getComputedStyle(JSON.parse('{}')).display); });
          }
          try { enter(); } catch { order += 'caught '; }
          console.log(order);`
        ]
      ])
    })
  }
  const absent = run(false)
  assert.ok(absent.certificate, JSON.stringify(absent.refusals))
  assert.doesNotMatch(absent.source, /gea::host::getComputedStyle\(/)
  assert.match(absent.source, /throwNullishInvocation<[^>]+>\("undefined", "function"\)/)
  assert.match(absent.source, /before /)
  assert.match(absent.source, /caught /)
  const elementRefusal = (result) => result.refusals.some(({ reason }) => reason.includes('for Element@1'))
  assert.ok(elementRefusal(run(true)))
  assert.ok(elementRefusal(run(false, true)))
})

test('a native abrupt initializer excludes later named surface writes', () => {
  const entry = resolve(fixture, 'index.ts')
  const core = resolve(root, '../core/packages/core')
  const run = (store, before = '', caught = false, inTry = false) => {
    const initialize = 'const transition: any = owner.startViewTransition(beforeCall());'
    const body = `${caught ? `try { ${initialize} } catch {}` : initialize} ${store}`
    return compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        function consume(callback) { callback(); }
        function beforeCall() { console.log('before invocation'); return null; }
        const owner = document.body.ownerDocument;
        ${before}
        function enter() {
          ${inTry ? `try { ${body} } catch { console.log('caught invocation'); }` : body}
        }
        try { enter(); } catch {}
        console.log(owner.privateTransition);`
        ]
      ])
    })
  }
  const write = 'owner.privateTransition = 1;'
  const hasAbsence = (result) =>
    [...result.graph.operations.values()].some(
      (operation) =>
        operation.family === 'property' &&
        operation.exactLiteralMemberAbsent &&
        operation.operands.some(({ role, source }) => role === 'key' && source.kind === 'constant' && source.text === 'privateTransition')
    )
  for (const absent of [run(write), run(`consume(function () { ${write} });`), run(write, '', false, true)]) {
    assert.equal(hasAbsence(absent), true)
    assert.ok(absent.certificate, JSON.stringify(absent.refusals))
    assert.deepEqual(absent.emissionRefusals, [])
    assert.match(absent.source, /throwNullishInvocation/)
    assert.match(absent.source, /before invocation/)
  }
  assert.equal(hasAbsence(run(write, 'owner.startViewTransition = () => ({});')), false)
  assert.equal(hasAbsence(run(write, '', true)), false)
})

test('a guarded native string getter retains an exact missing peer arm', () => {
  const entry = resolve(fixture, 'native-guarded-string-getter.js')
  const core = resolve(root, '../core/packages/core')
  const run = (store = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const node = document.createElement('input');
        function probe(receiver) { return 'value' in receiver ? receiver.value : ''; }
        ${store}
        console.log(probe(node), probe(window));
      `
        ]
      ])
    })
  const read = (result) =>
    [...result.graph.operations.values()].find(
      (operation) =>
        operation.family === 'property' &&
        operation.internalMethod === 'get' &&
        operation.operands.some(({ role, source }) => role === 'key' && source.kind === 'constant' && source.text === 'value')
    )
  const result = run()
  const closed = read(result)
  assert.ok(closed?.exactAbsentMemberArms?.length)
  assert.deepEqual(result.representations.plan.selected.get(closed.results[0].id), {
    kind: 'optional',
    payload: { kind: 'string' },
    absence: 'undefined'
  })
  const disjoint = run('function update(receiver) { receiver.value = "written"; } update(node); update({ unrelated: true });')
  const disjointRead = read(disjoint)
  assert.ok(disjointRead?.exactAbsentMemberArms?.length)
  assert.deepEqual(disjoint.representations.plan.selected.get(disjointRead.results[0].id), {
    kind: 'optional',
    payload: { kind: 'string' },
    absence: 'undefined'
  })
  const receiverCompletion = `
    function update(receiver) { receiver.value = "written"; }
    function source() { return document.startViewTransition(); }
    try { update(source()); } catch {}
  `
  assert.ok(read(run(receiverCompletion))?.exactAbsentMemberArms?.length)
  assert.equal(read(run(`${receiverCompletion} update(window);`))?.exactAbsentMemberArms, undefined)
  const registeredWriter = (after = '') => `
    let deferred;
    function register(cell, alias) {
      alias = cell;
      alias.then(function (value) { var captured = cell; captured.value = value; });
      ${after}
    }
    register({ then(publish) { deferred = publish; } }, null);
    try { register(window, null); } catch {}
    deferred('written');
  `
  assert.ok(read(run(registeredWriter()))?.exactAbsentMemberArms?.length)
  assert.equal(read(run(registeredWriter('cell = window;')))?.exactAbsentMemberArms, undefined)
  assert.equal(read(run(`window.then = callback => callback('written'); ${registeredWriter()}`))?.exactAbsentMemberArms, undefined)
  assert.equal(read(run('window.value = "written";'))?.exactAbsentMemberArms, undefined)
})

test('a different membership key excludes a named write when its own native absence seals', () => {
  const entry = resolve(fixture, 'native-guarded-sibling-write.js')
  const core = resolve(root, '../core/packages/core')
  const run = (store = '', linked = false) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
      export {};
      function update(receiver) { if ('selectionStart' in receiver) receiver.selectionEnd = 1; }
      const owner = ${linked ? "document.createTextNode('').nextSibling" : 'window'};
      ${store}
      try { update(owner); } catch {}
      try { console.log(owner.selectionEnd); } catch {}
    `
        ]
      ])
    })
  const provesEndAbsent = (result) =>
    [...result.graph.operations.values()].some(
      (operation) =>
        operation.family === 'property' &&
        operation.exactLiteralMemberAbsent &&
        operation.operands.some(({ role, source }) => role === 'key' && source.kind === 'constant' && source.text === 'selectionEnd')
    )
  assert.equal(provesEndAbsent(run()), true)
  assert.equal(provesEndAbsent(run('owner.selectionStart = 0;')), false)
  assert.equal(provesEndAbsent(run('', true)), true)
  assert.equal(provesEndAbsent(run('if (owner) owner.selectionStart = 0;', true)), false)
})

test('a projected native receiver proves a named expando absent and still checks nullish Get', () => {
  const entry = resolve(fixture, 'native-absent-named-expando.js')
  const core = resolve(root, '../core/packages/core')
  const run = (store = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        const node = document.createElement('button');
        function probe(receiver) { return null != receiver.privateEntry; }
        ${store}
        console.log(probe(node));
        try { console.log(probe(null)); } catch { console.log('caught nullish'); }
      `
        ]
      ])
    })
  const certified = (result) =>
    [...result.graph.operations.values()].some(
      (operation) =>
        operation.family === 'property' &&
        operation.exactLiteralMemberAbsent &&
        operation.operands.some(({ role, source }) => role === 'key' && source.kind === 'constant' && source.text === 'privateEntry')
    )
  const absent = run()
  assert.equal(certified(absent), true)
  assert.ok(absent.source, JSON.stringify(absent.refusals))
  const probe = absent.irBodies.find((body) => body.functionName === 'probe')
  assert.ok([...probe.blocks.values()].some((block) => block.operations.some((operation) => operation.form === 'require-object-coercible')))
  assert.equal(certified(run('node.privateEntry = 1;')), false)
})

test('absent native host lookup preserves argument effects and excludes closed callback entries', () => {
  const entry = resolve(fixture, 'index.ts')
  const core = resolve(root, '../core/packages/core')
  const host = resolve(root, '../core/packages/host')
  const run = (
    store,
    independentCaller = '',
    measureEffect = "console.log(getComputedStyle(JSON.parse('{}')).position);",
    observeKept = false
  ) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', host]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          let order = '';
          let canceled = false;
          function before() { order += 'before '; return null; }
          function eligible() { order += 'eligibility '; return Math.random() > 0.5; }
          const owner = document.body.ownerDocument;
          ${store}
          function measure() { canceled = true; ${measureEffect} }
          function later() { measure(); }
          function enter(after) {
            try {
              const transition: any = owner.startViewTransition({
                effect: before(),
                update: function updateCallback() { after(); }
              });
            } catch { order += 'caught '; }
            ${independentCaller}
          }
          enter(later);
          ${
            observeKept
              ? `function observe() { order += 'original left '; return Math.random() > 0.5 ? 0 : 1; }
               const kept = (observe() && canceled) && console.log('callback state changed');
               console.log(kept);`
              : "eligible() && canceled && console.log('callback state changed');"
          }
          console.log(order);`
        ]
      ])
    })
  const absent = run('')
  assert.ok(absent.certificate, JSON.stringify(absent.refusals))
  assert.doesNotMatch(absent.source, /gea::host::getComputedStyle\(/)
  assert.match(absent.source, /before /)
  assert.match(absent.source, /caught /)
  assert.match(absent.source, /eligibility /)
  assert.equal(absent.source.includes('callback state changed'), false)
  const callback = [...absent.graph.operations.values()].find(
    (operation) => operation.family === 'allocation' && operation.functionName === 'updateCallback'
  )
  assert.ok(callback?.callable)
  assert.ok(
    absent.irBodies.some((body) =>
      [...body.blocks.values()].some((block) =>
        block.operations.some((operation) => operation.kind === 'allocate-callable' && operation.functionId === callback.callable)
      )
    )
  )
  const elementRefusal = (result) => result.refusals.some(({ reason }) => reason.includes('for Element@1'))
  assert.ok(elementRefusal(run('owner.startViewTransition = (options) => { options.update(); throw 1; };')))
  assert.ok(elementRefusal(run('', 'after();')))
  const called = run('', 'after();', '')
  assert.ok(called.source, JSON.stringify(called.refusals))
  assert.equal(called.source.includes('callback state changed'), true)
  const kept = run('', '', '', true)
  assert.ok(kept.source, JSON.stringify(kept.refusals))
  assert.match(kept.source, /original left /)
  assert.equal(kept.source.includes('callback state changed'), false)
  const choice = [...kept.graph.operations.values()].find(
    (operation) =>
      operation.family === 'computation' &&
      operation.form === 'logical' &&
      operation.operands.some(({ role }) => role === 'condition') &&
      kept.textOfNode(String(operation.id).split('|').slice(1, -2).join('|'))?.startsWith('(observe() && canceled)')
  )
  const representation = choice && kept.representations.plan.selected.get(choice.results[0].id)
  assert.equal(representation?.kind, 'tagged-union')
  assert.deepEqual(representation.arms.map(({ value }) => value.domain).sort(), ['boolean', 'number'])
})

test('calls through installed host namespace paths lower to the host spellings', () => {
  const result = compile({ rootFileNames: [resolve(fixture, 'index.ts')], projectFileName: resolve(fixture, 'tsconfig.json') })
  assert.ok(result.certificate, JSON.stringify({ diagnostics: result.diagnostics.diagnostics, refusals: result.refusals }))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source, /gea::host::navigator\.bluetooth\.keyboard\.tap\(/)
  assert.match(result.source, /gea::host::navigator\.bluetooth\.keyboard\.up\(/)
  assert.match(result.source, /gea::host::navigator\.bluetooth\.enabled\(/)
  assert.match(result.source, /gea::host::Storage\.getItem\(/)
  assert.match(result.source, /gea::host::Storage\.setItem\(/)
  assert.match(result.source, /gea::host::Storage\.removeItem\(/)
  assert.match(result.source, /gea::host::documentCreateElementNS\([^\n]*"urn:example"/)
  assert.match(result.source, /gea::host::documentCreateElementNS\([^\n]*nullptr/)
  assert.match(result.source, /\.namespaceURI\(\)/)
  assert.match(result.source, /\.namespacePrefix\(\)/)
  assert.match(result.source, /\(\(void\)\([^\n]*\), 9\.0\)/)
  assert.match(result.source, /\(\(void\)\([^\n]*\), nullptr\)/)
  assert.match(result.source, /\.domNodeName\(\)/)
  assert.match(result.source, /\.characterData\(\)/)
  assert.match(result.source, /\.setCharacterData\(/)
  assert.match(result.source, /std::string\([^\n]*\.tagName\(\)\)/)
})

test('an installed native window can exclude a browser-only event constructor arm', () => {
  const entry = resolve(fixture, 'absent-window-member.ts')
  const host = resolve(root, '../core/packages/core/index.d.ts')
  const guard = `
    if ('object' === typeof window && 'function' === typeof window.ErrorEvent) {
      const event = new window.ErrorEvent('error')
      window.dispatchEvent(event)
    } else {
      console.log('native reporting fallback')
    }
  `
  const compileSource = (text) =>
    compile({
      rootFileNames: [entry, host],
      pluginOptions: new Map([
        ['gea.native-signature-core-root', resolve(root, '../core/packages/core')],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      sourceOverlay: new Map([[entry, text]])
    })
  const native = compileSource(`
    export {}
    const view = document.defaultView
    console.log(view.innerWidth, view.innerHeight, view.document.nodeName)
    ${guard}
  `)
  assert.ok(native.certificate, JSON.stringify({ diagnostics: native.diagnostics.diagnostics, refusals: native.refusals }))
  assert.match(native.source, /native reporting fallback/)
  assert.match(native.source, /gea::host::window/)
  assert.match(native.source, /\.innerWidth\(\)/)
  assert.match(native.source, /\.innerHeight\(\)/)
  assert.doesNotMatch(native.source, /dispatchEvent\(/)
  const shadowed = compileSource(`
    export {}
    function local(window: { ErrorEvent: new (message: string) => object }) { ${guard} }
    local({ ErrorEvent: class { constructor(message: string) {} } })
  `)
  assert.equal(shadowed.certificate, null)
  assert.ok(shadowed.diagnostics.diagnostics.some((diagnostic) => diagnostic.message.includes('dispatchEvent')))
  const written = compileSource(`
    export {}
    Object.defineProperty(window, 'ErrorEvent', {value: class {}})
    ${guard}
  `)
  assert.equal(written.source, null)
  assert.ok(written.emissionRefusals.some((refusal) => refusal.key === 'host-member-call:ObjectConstructor.defineProperty'))
})

test('a native Style answers both literal and computed property membership', () => {
  const entry = resolve(fixture, 'style-property-presence.ts')
  const host = resolve(root, '../core/packages/core/index.d.ts')
  const result = compile({
    rootFileNames: [entry, host],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    statedModuleSet: true,
    sourceOverlay: new Map([
      [
        entry,
        `
          export {}
          const style = document.createElement('div').style
          function has(key: string) { return key in style }
          console.log('animation' in style, has('transition'), has('unsupportedStyleKey'))

          let mixed: { fallback: boolean } | typeof style = { fallback: true }
          if (Math.random() > 0.5) mixed = style
          function mixedHas(key: string) { return key in mixed }
          console.log(mixedHas('fallback'), mixedHas('animation'))
        `
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify({ diagnostics: result.diagnostics.diagnostics, refusals: result.refusals }))
  assert.deepEqual(result.emissionRefusals, [])
  assert.ok((result.source?.match(/\.hasNamedProperty\(/g)?.length ?? 0) >= 3)
})

test('a closed string switch does not demand the host of an unreachable case', () => {
  const entry = resolve(fixture, 'inaccessible-host-case.js')
  const host = resolve(root, '../core/packages/core/index.d.ts')
  // A structurally identical declaration in another module cannot
  // authenticate the provider's closed NodeHandle property surface.
  const unverified = resolve(fixture, 'unverified-core.d.ts')
  const compileSwitch = (call, head, declaration = unverified) =>
    compile({
      rootFileNames: [entry, declaration],
      pluginOptions: new Map([
        ['gea.native-signature-core-root', resolve(root, '../core/packages/core')],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [declaration, readFileSync(host, 'utf8')],
        [
          entry,
          `
            // @ts-nocheck
            export {}
            function configure(tag) {
              switch (tag) {
                ${head}
                case 'select': return document.createElement(tag).options.length
              }
            }
            console.log(configure(${call}))
          `
        ]
      ])
    })
  const closed = compileSwitch("'button'", "case 'button': return 1")
  assert.ok(closed.certificate, JSON.stringify(closed.refusals))
  assert.ok(closed.source)
  assert.doesNotMatch(closed.source, /\.options\b/)

  for (const [call, head] of [
    ["'select'", "case 'button': return 1"],
    ["'button'", "case 'button': console.log(1)"]
  ]) {
    const live = compileSwitch(call, head)
    assert.equal(live.certificate, null)
    assert.ok(live.refusals.some((refusal) => refusal.stage === 'certify' && refusal.reason.includes('NodeHandle.options')))

    const known = compileSwitch(call, head, host)
    assert.ok(known.certificate, JSON.stringify(known.refusals))
    assert.match(known.source, /createElement\([^;]+;[\s\S]*if \(\!\(false\)\) gea::host::throwGetPropertyOfNullish<void>\(\);/)
  }
})

test('calling the stock Array constructor allocates native sparse storage', () => {
  const entry = resolve(fixture, 'native-called-array-constructor.js')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    javaScriptSources: true,
    sourceOverlay: new Map([
      [
        entry,
        `
      export {};
      const values = Array(Math.ceil(Math.random() * 3));
      console.log(values.length);
    `
      ]
    ])
  })
  assert.ok(result.source, JSON.stringify(result.refusals))
  assert.match(result.source, /->setLength\(/)
})

test('Gea selects the missing setImmediate fallback while preserving real bindings and implicit stores', () => {
  const entry = resolve(fixture, 'native-set-immediate-selection.js')
  const core = resolve(root, '../core/packages/core')
  const run = (setup, config = 'jsx-component-timer-initialization.tsconfig.json', companion) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts'), ...(companion ? [companion[0]] : [])],
      projectFileName: resolve(root, 'test/runtime', config),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          ${setup}
          const selected = "undefined" !== typeof setImmediate ? setImmediate : null;
          if (selected !== null) selected();
          else console.log("fallback");`
        ],
        ...(companion ? [companion] : [])
      ])
    })
  const missing = run('export {};')
  assert.ok(missing.source, JSON.stringify(missing.refusals))
  assert.match(missing.source, /console::log.*"fallback"/)
  assert.doesNotMatch(missing.source, /setImmediate|throwNullishInvocation/)

  const shadow = run('export {}; const setImmediate = () => console.log("local");')
  assert.ok(shadow.source, JSON.stringify(shadow.refusals))
  assert.match(shadow.source, /console::log.*"local"/)

  const provided = run('export {};', undefined, [
    resolve(fixture, 'native-set-immediate-companion.js'),
    'function setImmediate() { console.log("provided"); }'
  ])
  assert.ok(provided.source, JSON.stringify(provided.refusals))
  assert.match(provided.source, /console::log.*"provided"/)

  const implicit = 'setImmediate = () => console.log("installed");'
  const strict = run(implicit)
  assert.ok(strict.source, JSON.stringify(strict.refusals))
  assert.match(strict.source, /throwReferenceError/)

  // Sloppy PutValue can create this global property. Until the compiler
  // represents that write, preserve the existing failure to emit it.
  for (const store of [implicit, '[setImmediate] = [() => console.log("installed")];']) {
    assert.equal(run(store, 'native-callable-readonly-set-sloppy.tsconfig.json').source, null)
  }
})

test('an installed native function closes its typeof-selected fallback', () => {
  const entry = resolve(fixture, 'native-queue-microtask-selection.js')
  const core = resolve(root, '../core/packages/core')
  const run = (setup = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/jsx-component-timer-initialization.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        ${setup}
        const local = typeof Promise === 'function' ? Promise : undefined;
        const schedule = typeof queueMicrotask === 'function' ? queueMicrotask : () => { local.resolve(null); };
        schedule(() => console.log('QUEUED'));
      `
        ]
      ])
    })
  const installed = run()
  assert.ok(installed.source, JSON.stringify(installed.refusals))
  assert.match(installed.source, /queuePromiseJob/)
  const replaced = run("globalThis.queueMicrotask = JSON.parse('{}').job;")
  assert.ok(replaced.emissionRefusals.some(({ key }) => key === 'property-access:constructor-value-dispatch:native-result'))
})

test('borrowed native Array push mutates the explicit receiver', () => {
  const entry = resolve(fixture, 'native-borrowed-array-receiver.js')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    javaScriptSources: true,
    sourceOverlay: new Map([
      [
        entry,
        `
      export {};
      const owner = [1], explicit = [7];
      owner.push.apply(explicit, [2,3]);
      console.log(owner.length, explicit.length);
    `
      ]
    ])
  })
  assert.ok(result.source, JSON.stringify(result.refusals))
  const lengthReceivers = [...result.source.matchAll(/(gea_global_decl_\w+)->length\(\)/g)].map((match) => match[1])
  const mutation = /\((gea_global_decl_\w+)->appendRange\(/.exec(result.source)?.[1]
  assert.equal(lengthReceivers.length, 3)
  assert.notEqual(mutation, lengthReceivers[1])
  assert.equal(mutation, lengthReceivers[2])
})

test('a proved native push.apply ignores an unrelated computed write', () => {
  const entry = resolve(fixture, 'native-closed-array-apply.js')
  const run = (before, caller = "collect([{value: 'second'}]);") =>
    compile({
      rootFileNames: [entry],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
        export {};
        ${before}
        var errors = null;
        function collect(values) {
          if (values !== null)
            errors === null ? errors = values : errors.push.apply(errors, values);
        }
        collect([{value: 'first'}]);
        ${caller}
        console.log(errors.length);
      `
        ]
      ])
    })

  const unrelated = `const key = JSON.parse('"dummy"');
    const box = JSON.parse('{}');
    box[key] = true;`
  const native = run(unrelated)
  assert.ok(native.source, JSON.stringify(native.refusals))
  assert.match(native.source, /gea::runtime::array::pushFromApplyArguments/)
  const proved = (result) => [...result.graph.operations.values()].some((op) => op.stockArrayPushApply)
  assert.equal(proved(native), true)
  assert.equal(proved(run('Array.prototype.push.apply = () => 0;')), false)
  assert.equal(proved(run(unrelated, "collect(JSON.parse('[{}]'));")), false)
})

test('a private accessor probe retains its literal native owner', () => {
  const entry = resolve(fixture, 'native-private-accessor-probe.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/jsx-component-timer-initialization.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    statedModuleSet: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      let supported = false;
      try {
        var options = {};
        Object.defineProperty(options, 'passive', {get: function() { supported = true; }});
        window.addEventListener('test', options, options);
        window.removeEventListener('test', options, options);
      } catch (error) {
        supported = false;
      }
      console.log(supported);
    `
      ]
    ])
  })
  assert.ok(result.source, JSON.stringify(result.refusals))
  assert.match(result.source, /installNativeDescriptorGetter/)
  assert.match(result.source, /gea::host::window\.addEventListener\(/)
  assert.match(result.source, /gea::host::window\.removeEventListener\(/)
})

test('tagged native DOM setters preserve nullable string coercion and receiver failure', () => {
  const entry = resolve(fixture, 'native-operators.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      const text = document.createTextNode('old');
      const element = document.createElement('p');
      function pick() {
        if (Math.random() > .8) return undefined;
        if (Math.random() > .8) return null;
        if (Math.random() > .5) return text;
        return element;
      }
      const node = pick();
      node.nodeValue = Math.random() > .5 ? null : "updated";
    `
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source, /throwGetPropertyOfNullish<void>\("undefined", "set"\)/)
  assert.match(result.source, /throwGetPropertyOfNullish<void>\("null", "set"\)/)
  assert.match(result.source, /setCharacterData\([^\n]*has_value\(\)[^\n]*std::string\(""\)/)
  assert.doesNotMatch(result.source, /setCharacterData\([^\n]*gea_box/)
})

test('a prefixed DOM Set uses the exact native owners of a guarded alias', () => {
  const entry = resolve(fixture, 'native-sidecar-work-cursor.js')
  const core = resolve(root, '../core/packages/core')
  const run = (foreignEntry, namedSetter = false) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
      export {};
      const key = 'privateProps' + Math.random().toString(36);
      function Frame(tag) { this.tag = tag; this.state = null; }
      function allocate(tag) { return new Frame(tag); }
      function commit(frame, props) {
        try {
          var domElement = frame.state;
          update(domElement);
          ${namedSetter ? "domElement.nodeValue = 'updated';" : 'domElement[key] = props;'}
        } catch {}
      }
      function update(node) { node.setAttribute('class', 'x'); }
      function dispatch(frame) {
        switch (frame.tag) {
          case 5: commit(frame, { mark: 1 }); break;
          case 7: console.log(frame.state.mark); break;
        }
      }
      const elementFrame = allocate(5);
      elementFrame.state = document.createElement('p');
      const stateFrame = allocate(7);
      stateFrame.state = { mark: 7 };
      dispatch(elementFrame);
      dispatch(stateFrame);
      ${foreignEntry ? 'commit(stateFrame, { mark: 9 });' : ''}
    `
        ]
      ])
    })
  const storeOf = (result) =>
    [...result.irBodies.find(({ functionName }) => functionName === 'commit').blocks.values()]
      .flatMap(({ operations }) => operations)
      .find(({ kind }) => kind === 'set')
  const exact = run(false)
  assert.ok(exact.certificate, JSON.stringify(exact.refusals))
  assert.deepEqual(exact.emissionRefusals, [])
  assert.match(exact.source, /setOwnNativeProperty<gea::NativeFieldLeafPolicy>/)
  const exactStore = storeOf(exact)
  assert.equal(exactStore.receiver.representation.kind, 'native-handle')
  assert.equal(exactStore.nativeDomExtensionWrite, 'privateProps')
  const mixedStore = storeOf(run(true))
  assert.equal(mixedStore.receiver.representation.kind, 'optional')
  assert.equal(mixedStore.receiver.representation.payload.kind, 'tagged-union')
  assert.equal(mixedStore.nativeDomExtensionWrite, undefined)

  const named = run(false, true)
  assert.ok(named.certificate, JSON.stringify(named.refusals))
  assert.deepEqual(named.emissionRefusals, [])
  assert.equal(storeOf(named).receiver.representation.kind, 'native-handle')
  assert.match(named.source, /\.setCharacterData\(/)
  assert.doesNotMatch(named.source, /nativeDynamicSet[^\n]*nodeValue/)
  assert.equal(storeOf(run(true, true)).receiver.representation.payload.kind, 'tagged-union')
})

test('mixed native scalar Gets authenticate absence outside a same-key guard', () => {
  const entry = resolve(fixture, 'native-operators.js')
  const core = resolve(root, '../core/packages/core')
  const run = (withOrdinaryArm, beforeRead = '', key = 'textContent') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
      export {};
      var root = null;
      function chooseRoot() {
        root = Math.random() > .5 ? document.createElement('p') : window;
        ${withOrdinaryArm ? `if (Math.random() > .5) root = { ${key}: 7 };` : ''}
      }
      function read() { console.log('value' in root ? 'input' : root.${key}); }
      chooseRoot();
      ${beforeRead}
      read();
    `
        ]
      ])
    })
  const getterOf = (result) =>
    [...result.irBodies.find(({ functionName }) => functionName === 'read').blocks.values()]
      .flatMap(({ operations }) => operations)
      .find((operation) => operation.kind === 'get' && operation.receiver.representation.kind !== 'native-handle')
  const exact = run(false)
  assert.ok(exact.certificate, JSON.stringify(exact.refusals))
  assert.deepEqual(exact.emissionRefusals, [])
  assert.match(exact.source, /\.domTextContent\(\)/)
  const getter = getterOf(exact)
  assert.deepEqual(getter.result.representation, { kind: 'optional', payload: { kind: 'string' }, absence: 'undefined' })
  assert.equal(getter.exactAbsentMemberArms.length, 1)
  const mixed = getterOf(run(true))
  assert.equal(mixed.exactAbsentMemberArms, undefined)
  assert.equal(mixed.result.representation.kind, 'dynamic')
  const abruptWriter = run(
    false,
    `
    function missing() { throw 7; }
    function write(value) { value.textContent = 'test'; }
    try { write(missing()); } catch {}
  `
  )
  assert.ok(abruptWriter.certificate, JSON.stringify(abruptWriter.refusals))
  assert.deepEqual(abruptWriter.emissionRefusals, [])
  assert.equal(getterOf(abruptWriter).exactAbsentMemberArms.length, 1)

  const optional = run(false, '', 'contentEditable')
  assert.ok(optional.certificate, JSON.stringify(optional.refusals))
  assert.deepEqual(optional.emissionRefusals, [])
  assert.match(optional.source, /\.domContentEditable\(\)/)
  const optionalRead = getterOf(optional)
  assert.deepEqual(optionalRead.result.representation, { kind: 'optional', payload: { kind: 'string' }, absence: 'undefined' })
  assert.equal(optionalRead.exactAbsentMemberArms.length, 1)
  const mixedOptional = getterOf(run(true, '', 'contentEditable'))
  assert.equal(mixedOptional.exactAbsentMemberArms, undefined)
  assert.equal(mixedOptional.result.representation.kind, 'dynamic')
})

test('a nullable module binding keeps strings from a native getter choice', () => {
  const entry = resolve(fixture, 'native-operators.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    statedModuleSet: true,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      let root = null, saved = null;
      function chooseRoot() { root = Math.random() > .5 ? document.createElement('input') : window; }
      function update() { saved = 'value' in root ? root.value : root.textContent; }
      function clear() { saved = root = null; }
      function read(index) {
        const end = 'value' in root ? root.value : root.textContent;
        return saved[index] === end[index] && end.length > 0;
      }
      chooseRoot();
      update();
      try { console.log(read(Math.random() > .5 ? 0 : 1)); } catch {}
      clear();
      console.log(saved === null);
    `
      ]
    ])
  })
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.deepEqual(result.emissionRefusals, [])
  const update = result.irBodies.find(({ functionName }) => functionName === 'update')
  const write = [...update.blocks.values()]
    .flatMap(({ operations }) => operations)
    .find(
      (operation) =>
        operation.kind === 'convert' && result.textOfNode(operation.lineage.split('|').slice(2, 6).join('|'))?.startsWith("saved = 'value'")
    )
  const stored = write?.result.representation
  assert.ok(stored)
  assert.equal(stored.kind, 'tagged-union')
  assert.deepEqual(stored.arms.map(({ value }) => value.kind).sort(), ['null', 'string', 'undefined'])
  const read = result.irBodies.find(({ functionName }) => functionName === 'read')
  const gets = [...read.blocks.values()].flatMap(({ operations }) => operations).filter(({ kind }) => kind === 'get')
  for (const expression of ['saved[index]', 'end[index]', 'end.length']) {
    const operation = gets.find((get) => result.textOfNode(get.lineage.split('|').slice(2, 6).join('|')) === expression)
    assert.deepEqual(
      operation?.result.representation,
      expression === 'end.length'
        ? { kind: 'scalar', domain: 'number' }
        : { kind: 'optional', payload: { kind: 'string' }, absence: 'undefined' }
    )
  }
  assert.match(result.source, /charAtOrAbsent/)
  assert.match(result.source, /throwGetPropertyOfNullish<gea::Optional<std::string>>\("null"\)/)
})

test('an inactive named sidecar read selects its native receiver after evaluation', () => {
  const entry = resolve(fixture, 'native-union-text.js')
  const core = resolve(root, '../core/packages/core')
  const run = (phase) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `export {}; const node=document.createElement('button');
      function check(/** @type {import('${resolve(core, 'index.d.ts')}').Node | {event:number,listeners:number[]} | null} */ input) {
        if (!input) return;
        // @ts-ignore synthetic host extension under test
        console.log(input.attachments === undefined);
      }
      function owner(phase){switch(phase){case 1:return node;default:throw Error('closed writer');}}
      function write(phase){switch(phase){case 1:owner(0).attachments=3;break;}} write(0);
      function foreign(phase){switch(phase){case 1:return {event:0,listeners:[1]};default:throw Error('closed');}} try{check(foreign(${phase}));}catch{} check(node); check(null);`
        ]
      ])
    })
  const readOf = (result) =>
    [...result.graph.operations.values()].find((operation) => operation.nativeDomExtensionRead?.exactKey === 'attachments')
      ?.nativeDomExtensionRead
  const inactive = run(0)
  assert.deepEqual(inactive.refusals, [])
  assert.ok(inactive.source)
  const receipt = readOf(inactive)
  assert.ok(receipt?.receiverProjection)
  assert.equal(receipt.abruptWriters.length, 1)
  assert.deepEqual(receipt.writers, [])

  const live = run(1)
  assert.equal(readOf(live)?.receiverProjection, undefined)
  assert.ok(live.source)
  assert.match(live.source, /\.is<\d+>\(\) \? gea::Value\(\) : \(gea::nativeDynamicGet\(.*literalPropertyKey<"attachments">/)
})

test('mixed native and ordinary field payloads compare their original owners', () => {
  const entry = resolve(fixture, 'native-operators.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    statedModuleSet: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      const node = document.createElement('button');
      const record = {state: 1};
      function Frame(tag) { this.tag = tag; this.state = null; }
      function fill(frame) {
        switch (frame.tag) {
          case 1: frame.state = node; break;
          case 2: frame.state = record; break;
        }
      }
      function same(frame, target) { return !!frame && frame.state === target; }
      function selectRight() { return Math.random() > .5 ? window : node; }
      const first = new Frame(1), other = new Frame(2);
      fill(first); fill(other);
      console.log(same(first, selectRight()), same(other, selectRight()));
    `
      ]
    ])
  })
  assert.deepEqual(result.diagnostics.diagnostics, [])
  assert.deepEqual(result.refusals, [])
  assert.match(result.source, /gea::weakCollectionIdentity\(/)
  assert.match(result.source, /gea::detail::mapRefKeyIdentity\(/)
})

test('closed mixed owner field absence preserves Get effects', () => {
  const entry = resolve(fixture, 'native-union-text.js')
  const core = resolve(root, '../core/packages/core')
  const run = (ordinary) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
      export {};
      const node = document.createElement('button');
      function Owner() { this.value = 1; }
      const other = ${ordinary};
      const frame = {state: Math.random() > 0.5 ? node : Math.random() > 0.5 ? other : null};
      if (frame.state.complete) console.log('complete');
      else console.log('pending');
    `
        ]
      ])
    })
  const prove = (result) =>
    [...result.graph.operations.values()].some(
      (op) =>
        op.family === 'property' &&
        op.exactLiteralMemberAbsent &&
        op.operands.some((operand) => operand.role === 'key' && operand.source.text === 'complete')
    )
  const absent = run('{different: 1}')
  assert.equal(prove(absent), true)
  assert.deepEqual(absent.refusals, [])
  assert.ok(absent.source)
  assert.match(absent.source, /throwGetPropertyOfNullish<void>/)
  const constructed = run('new Owner()')
  assert.equal(prove(constructed), true)
  assert.deepEqual(constructed.refusals, [])
  assert.equal(prove(run('{get complete() { console.log("getter"); return undefined; }}')), false)
  assert.equal(prove(run('{complete: true}')), false)
})

test('recursive native argument relays preserve exact external and nullish inputs', () => {
  const entry = resolve(fixture, 'native-union-text.js')
  const core = resolve(root, '../core/packages/core')
  const run = (origin) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
      export {};
      const parent = document.createElement('div');
      const reference = document.createElement('button');
      parent.appendChild(reference);
      function sibling(tag) { return tag ? reference : parent.firstChild; }
      function place(depth, before) {
        if (depth === 0)
          before ? parent.insertBefore(document.createElement('div'), before)
                 : ((before = depth > 0 ? parent.firstChild : parent), before.appendChild(document.createElement('div')));
        else {
          if (depth === 1) before = null;
          place(depth - 1, before);
        }
      }
      place(2, ${origin});
    `
        ]
      ])
    })
  const exact = run('sibling(Math.random() > 0.5)')
  const before = [...exact.graph.operations.values()].find(
    (operation) =>
      operation.family === 'binding' &&
      /^op\|(node\|[^|]+\|Parameter\|\d+)\|binding\|/.test(operation.id) &&
      exact.textOfNode(operation.id.split('|').slice(1, 5).join('|')) === 'before'
  )
  const carrier = exact.representations.plan.selected.get(before?.results[0]?.id)
  assert.equal(carrier?.kind, 'optional')
  assert.equal(carrier.absence, 'null')
  assert.equal(carrier.payload.kind, 'tagged-union')
  assert.deepEqual(carrier.payload.arms.map(({ value }) => value.protocol).sort(), ['ButtonElement', 'Node'])
  assert.ok(exact.certificate, JSON.stringify(exact.refusals))
  assert.deepEqual(exact.refusals, [])
  assert.ok(exact.source)
  assert.doesNotMatch(exact.source, /Value::box\([^\n]*NodeHandle/)
  const foreign = run('JSON.parse("{}")')
  assert.ok(foreign.refusals.length || !foreign.source)
})

test('a leading comparison Get preserves nullish throws after an excluded record producer', () => {
  const entry = resolve(fixture, 'leading-nullish-record.js')
  const core = resolve(root, '../core/packages/core')
  const run = (enabled, early = '', trackMap = false) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
export {};
${early}
var queue = null;
const enabled = ${enabled};
${trackMap ? 'const map = new Map();' : ''}
function publish(event) {
  const record = { blockedOn: null, nativeEvent: event };
  queue = record;
  ${trackMap ? 'map.set(3, record);' : ''}
}
function dispatch() { if (enabled) publish(3); else console.log('first'); }
function replay(queued) {
  if (null !== queued.blockedOn) return;
  console.log('REPLAYED', queued.nativeEvent);
}
dispatch();
${trackMap ? 'function replayMap(value) { replay(value); } map.forEach(replayMap);' : ''}
try { replay(queue); } catch { console.log('CAUGHT'); }
`
        ]
      ])
    })
  const abrupt = (result) =>
    [...result.graph.operations.values()].some((operation) => operation.family === 'property' && operation.abruptGetReceiver === 'nullish')
  for (const result of [run(false), run(false, '', true), run(false, `try { replay(queue); } catch { console.log('EARLY'); }`)]) {
    assert.ok(result.source, JSON.stringify(result.emissionRefusals))
    assert.match(result.source, /if \(!\(false\)\) gea::host::throwGetPropertyOfNullish<void>\(\)/)
    assert.ok(result.source.includes('CAUGHT'))
    assert.ok(!result.source.includes('"REPLAYED"'))
  }
  for (const live of [run(true), run(true, '', true)]) {
    assert.ok(live.source, JSON.stringify(live.emissionRefusals))
    assert.equal(abrupt(live), false)
    assert.ok(live.source.includes('"REPLAYED"'))
  }
})

test('a CommonJS callable sum supplies its native optional array to a binding pattern', () => {
  const entry = resolve(fixture, 'array-return-entry.ts')
  const library = resolve(fixture, 'array-return-library.js')
  const core = resolve(root, '../core/packages/core')
  const run = (alternate) =>
    compile({
      includeIr: true,
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/jsx-inline-event-parameter.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
import {install,read} from './array-return-library';
function exercise(flag) {
  install(flag);
  try { const [state] = read(); console.log(state); } catch { console.log('caught'); }
}
exercise(false);
exercise(true);
`
        ],
        [
          library,
          `// @ts-nocheck
'use strict';
const state = { dispatch: null };
const other = { run: function () { ${alternate} } };
const array = { run: function () { return [5, 7]; } };
exports.install = function (flag) { state.dispatch = flag ? other : array; };
exports.read = function () { return state.dispatch.run(); };
`
        ]
      ])
    })
  const operations = (result) =>
    (result.irBodies ?? [])
      .filter((body) => body.functionName === 'exercise')
      .flatMap((body) => [...body.blocks.values()].flatMap((block) => block.operations))
  for (const alternate of ["throw Error('wrong');", 'return;']) {
    const result = run(alternate)
    assert.ok(result.source, JSON.stringify(result.emissionRefusals))
    const steps = operations(result)
    assert.ok(
      steps.some(
        (step) =>
          step.kind === 'compute' &&
          step.operator === 'RequireIterablePresent' &&
          step.operands[0]?.representation.kind === 'optional' &&
          step.result.representation.kind === 'array-object'
      )
    )
    assert.ok(
      !steps.some(
        (step) =>
          step.kind === 'get-iterator' ||
          (step.kind === 'convert' &&
            step.source.representation.kind === 'optional' &&
            step.source.representation.payload.kind === 'array-object')
      )
    )
  }
  const custom = run('return { [Symbol.iterator]: function* () { yield 42; } };')
  assert.ok(custom.source, JSON.stringify(custom.emissionRefusals))
  assert.ok(operations(custom).some((step) => step.kind === 'get-iterator' && step.receiver.representation.kind === 'dynamic'))
})

test('finite computed event reads retain native scalars, arrays and proved absence', () => {
  const entry = resolve(fixture, 'native-event-method-effects.js')
  const core = resolve(root, '../core/packages/core')
  const run = (before = '') =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          entry,
          `// @ts-nocheck
          export {};
          const owner = document.createElement('div');
          const layout = {button:0, altKey:0, relatedTarget:0, touches:0};
          function dispatch(name, nativeEvent) {
            ${before}
            for (const key in layout) console.log(typeof nativeEvent[key]);
          }
          owner.addEventListener('click', dispatch.bind(null, 'click'));`
        ]
      ])
    })
  const receipt = (result) =>
    [...result.graph.operations.values()].find((operation) => operation.family === 'property' && operation.nativeCallbackComputedKeys)
      ?.nativeCallbackComputedKeys
  const completed = run()
  assert.deepEqual(completed.refusals, [])
  assert.deepEqual(receipt(completed), [
    { key: 'button', kind: 'scalar' },
    { key: 'altKey', kind: 'scalar' },
    { key: 'relatedTarget', kind: 'absent' },
    { key: 'touches', kind: 'array' }
  ])
  const lowered = completed.source.split('\n').find((line) => line.includes('gea_keyed_name'))
  assert.ok(lowered?.includes('gea::ArrayObject<gea::framework::events::TouchPoint>'))
  assert.ok(lowered.includes('gea::Undefined{}'))
  assert.ok(!lowered.includes('gea::Value'))
  assert.equal(receipt(run('nativeEvent.relatedTarget = 1;')), undefined)
})

test('a guarded constructor relay keeps its incoming DOM event native', () => {
  const entry = resolve(fixture, 'native-event-method-effects.js')
  const core = resolve(root, '../core/packages/core')
  const text = `// @ts-nocheck
    export {};
    const owner = document.createElement('div');
    const fields = { button: 0, altKey: 0 };
    function factory(layout) {
      function Synthetic(nativeEvent) {
        this.nativeEvent = nativeEvent;
        for (const key in layout) console.log(typeof nativeEvent[key]);
        console.log(nativeEvent.button);
      }
      return Synthetic;
    }
    const Wrapper = factory(fields);
    function collect(nativeEvent, enabled) {
      enabled && ((nativeEvent = new Wrapper(nativeEvent)), console.log(typeof nativeEvent));
    }
    function dispatch(name, nativeEvent) {
      collect(nativeEvent, true);
    }
    owner.addEventListener('click', dispatch.bind(null, 'click'));`
  const rewritten = reusedNumericLoopBindingSourceTransform({ fileName: entry, text })
  assert.ok(rewritten)
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    includeIr: true,
    sourceOverlay: new Map([[entry, rewritten]])
  })
  assert.ok(result.certificate)
  assert.deepEqual(result.refusals, [])
  assert.deepEqual(result.emissionRefusals, [])
  for (const name of ['Synthetic', 'collect']) {
    const event = result.irBodies.find((body) => body.functionName === name)?.abi.parameters[0]?.value
    assert.equal(event?.kind, 'native-handle', name)
    assert.equal(event.native, 'gea::framework::events::PointerEvent', name)
  }
})

test('a factory constructor field stores and clears a linked native callback value', () => {
  const entry = resolve(fixture, 'native-event-method-effects.js')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    javaScriptSources: true,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
      export {};
      function makeEvent() {
        function Synthetic() { this.currentTarget = null; return this; }
        Object.assign(Synthetic.prototype, { stop() { return false; } });
        return Synthetic;
      }
      const Synthetic = makeEvent();
      const owner = document.createElement('button');
      function process(queue) {
        for (let i = 0; i < queue.length; i++) {
          const event = queue[i].event;
          const listeners = queue[i].listeners;
          for (let j = 0; j < listeners.length; j++) {
            const currentTarget = listeners[j].currentTarget;
            event.currentTarget = currentTarget;
            console.log(event.currentTarget === owner);
            event.currentTarget = null;
          }
        }
      }
      function dispatch(name, nativeEvent) {
        const event = new Synthetic();
        process([{event, listeners: [{currentTarget: nativeEvent.target}]}]);
        console.log(event.currentTarget === null);
      }
      owner.addEventListener('click', dispatch.bind(null, 'click'));
    `
      ]
    ])
  })
  assert.ok(result.certificate)
  assert.deepEqual(result.refusals, [])
  assert.deepEqual(result.emissionRefusals, [])
  const body = result.irBodies.find(({ functionName }) => functionName === 'process')
  const stores = [...body.blocks.values()].flatMap(({ operations }) => operations.filter(({ kind }) => kind === 'set'))
  assert.equal(stores.length, 2)
  assert.ok(stores.every(({ value }) => value.representation.kind === 'native-handle'))
  assert.ok(result.source.includes('->currentTarget = (gea::embedded::ui::NodeHandle());'))
})

test('a message handler set on a native port keeps no function source text', () => {
  const entry = resolve(fixture, 'message-handler.ts')
  const core = resolve(root, '../core/packages/core')
  const run = (extra) =>
    compile({
      rootFileNames: [entry, resolve(core, 'index.d.ts')],
      projectFileName: resolve(root, 'test/runtime/jsx-inline-event-parameter.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      plugins: [geaPlugin],
      sourceOverlay: new Map([
        [
          entry,
          `const channel = new MessageChannel()
          let received = 0
          channel.port1.onmessage = (event) => { if (event.data === 'ping') received += 7331 }
          channel.port2.postMessage('ping')
          export const count = (): number => received
          ${extra}`
        ]
      ])
    })
  const plain = run('')
  assert.match(plain.source ?? '', /hostworker::setOnMessage\(/, JSON.stringify([plain.refusals, plain.emissionRefusals]))
  assert.doesNotMatch(plain.source, /entryWithFacts</)
  assert.doesNotMatch(plain.source, /received \+= 7331/)
  // A handler that does become an unknown value still keeps its text.
  const observed = run('const held: unknown = count; console.log(String(held))')
  assert.match(observed.source ?? '', /received \+= 7331/, JSON.stringify([observed.refusals, observed.emissionRefusals]))
})

test('a canvas painter receives its strip of rows as a native typed array', () => {
  const entry = resolve(fixture, 'draw-rows.ts')
  const core = resolve(root, '../core/packages/core')
  const result = compile({
    rootFileNames: [entry, resolve(core, 'index.d.ts')],
    projectFileName: resolve(root, 'test/runtime/jsx-inline-event-parameter.tsconfig.json'),
    pluginOptions: new Map([
      ['gea.native-signature-core-root', core],
      ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
    ]),
    plugins: [geaPlugin],
    sourceOverlay: new Map([
      [
        entry,
        `import type { GeaCanvasElement } from '../../../../core/packages/core/index'
        const paint = (pixels: Uint16Array, y: number, rows: number): void => {
          for (let i = 0; i < pixels.length; i++) pixels[i] = y * 7331 + rows
        }
        const canvas = document.createElement('canvas') as unknown as GeaCanvasElement
        canvas.getContext('2d').drawRows(paint)`
      ]
    ])
  })
  const source = result.source ?? ''
  assert.match(source, /gea_ir::canvasDrawRows\(/, JSON.stringify([result.refusals, result.emissionRefusals]))
  const painter = source
    .split('\n')
    .find((line) => line.startsWith('void gea_body') && line.includes('TypedArray<uint16_t>') && line.endsWith('{'))
  assert.ok(painter, 'the painter takes a Uint16Array')
  assert.doesNotMatch(painter, /gea::Value/)
})

test('ambient viewport paths require a closed read-only surface and direct reads', () => {
  const entry = resolve(fixture, 'array-return-entry.ts')
  const env = resolve(fixture, 'viewport.d.ts')
  const core = resolve(root, '../core/packages/core')
  const surface = 'declare const window: { readonly innerWidth: number; readonly innerHeight: number };'
  const run = (extra = '', declaration = surface) =>
    compile({
      rootFileNames: [entry, env],
      projectFileName: resolve(root, 'test/runtime/jsx-inline-event-parameter.tsconfig.json'),
      pluginOptions: new Map([
        ['gea.native-signature-core-root', core],
        ['gea.native-signature-host-root', resolve(root, '../core/packages/host')]
      ]),
      plugins: [geaPlugin],
      statedModuleSet: true,
      moduleResolution: new Map(),
      sourceOverlay: new Map([
        [entry, '// @ts-nocheck\nexport const width = window.innerWidth; console.log(width); ' + extra],
        [env, declaration]
      ])
    })
  const result = run()
  assert.match(result.source ?? '', /gea::host::window\.innerWidth\(\)/, JSON.stringify(result.emissionRefusals))
  for (const [index, rejected] of [
    run('const alias = window; console.log(alias.innerHeight)'),
    run('window.innerWidth = 2'),
    run('', surface.replace('readonly ', '')),
    run('', surface + surface)
  ].entries()) {
    assert.doesNotMatch(rejected.source ?? '', /gea::host::window\.innerWidth\(\)/, String(index))
  }
})
