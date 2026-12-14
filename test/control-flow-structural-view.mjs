import { executableSuffix } from './executable-suffix.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { compile } from '../dist/compiler.js'

test('JavaScript can probe an optional global with typeof', () => {
  const entry = resolve(import.meta.dirname, 'optional-global-probe.js')
  const compileJavaScript = (source) =>
    compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, source]]) })
  const probe = compileJavaScript('console.log(typeof (MissingOptionalAPI))')
  assert.ok(probe.certificate, JSON.stringify(probe.diagnostics.diagnostics))
  const property = compileJavaScript('console.log(typeof MissingOptionalAPI.value)')
  assert.ok(property.diagnostics.diagnostics.some((row) => row.message.includes("Cannot find name 'MissingOptionalAPI'")))
  const guarded = compileJavaScript('console.log("undefined" !== typeof MissingOptionalAPI ? MissingOptionalAPI : null)')
  assert.ok(guarded.certificate, JSON.stringify([...guarded.diagnostics.diagnostics, ...guarded.refusals]))
  assert.ok(guarded.source)
  const live = compileJavaScript('console.log("undefined" === typeof MissingOptionalAPI ? MissingOptionalAPI : null)')
  assert.ok(live.diagnostics.diagnostics.some((row) => row.message.includes("Cannot find name 'MissingOptionalAPI'")))
  const block = compileJavaScript('if ("object" === typeof MissingOptionalAPI) console.log(MissingOptionalAPI.value); console.log("ready")')
  assert.ok(block.source, JSON.stringify([...block.diagnostics.diagnostics, ...block.refusals]))
  const logical = compileJavaScript('console.log("undefined" === typeof MissingOptionalAPI || MissingOptionalAPI.value)')
  assert.ok(logical.source, JSON.stringify([...logical.diagnostics.diagnostics, ...logical.refusals]))
  const compound = compileJavaScript(`
    if (("object" === typeof MissingOptionalAPI) && "function" === typeof MissingOptionalAPI.now) {
      const clock = MissingOptionalAPI;
      console.log(clock.now());
    } else console.log("fallback");
  `)
  assert.ok(compound.source, JSON.stringify([...compound.diagnostics.diagnostics, ...compound.refusals]))
  const liveCompound = compileJavaScript(`
    if (("undefined" === typeof MissingOptionalAPI) || "function" === typeof MissingOptionalAPI.now) {
      console.log(MissingOptionalAPI.now());
    }
  `)
  assert.ok(liveCompound.diagnostics.diagnostics.some((row) => row.id.startsWith('checker/2304/')))
})

test('a JavaScript local can store values from a proven disjoint union', () => {
  const entry = resolve(import.meta.dirname, 'reused-javascript-local.js')
  const compileJavaScript = (source) =>
    compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, source]]) })
  const inferred = compileJavaScript('let value = "first"; console.log(value); value = 1; console.log(value)')
  assert.ok(inferred.certificate, JSON.stringify(inferred.diagnostics.diagnostics))
  assert.match(inferred.source, /TaggedUnion/)
  const declared = compileJavaScript('/** @type {string} */ let value = "first"; value = 1; console.log(value)')
  assert.ok(declared.diagnostics.diagnostics.some((row) => row.message.includes("not assignable to type 'string'")))
  const switched = compileJavaScript(`
    let mode = false
    if (Math.random() >= 0) mode = "ready"
    switch (mode) {
      case "ready": console.log("ready"); break
      case false: console.log("false"); break
    }
  `)
  assert.ok(switched.certificate, JSON.stringify(switched.diagnostics.diagnostics))
})

test('JavaScript can test a closed dispatcher result proved to be undefined', () => {
  const entry = resolve(import.meta.dirname, 'void-dispatcher.js')
  const run = (source) =>
    compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, `export {}; ${source}`]]) })
  const exact = run('function noop() {} const dispatcher = { f: noop }; const result = dispatcher.f(); console.log(result || true)')
  assert.ok(exact.source, JSON.stringify([...exact.diagnostics.diagnostics, ...exact.refusals]))
  const snapshot = run(`
    function noop() {}
    const internals = { d: { f: noop } };
    const dispatcher = internals.d;
    internals.d = { f: () => true };
    const result = dispatcher.f();
    console.log(result || false);
  `)
  assert.ok(snapshot.source, JSON.stringify([...snapshot.diagnostics.diagnostics, ...snapshot.refusals]))
  const replacedBeforeCapture = run(`
    function noop() {}
    const internals = { d: { f: noop } };
    internals.d = { f: () => true };
    const dispatcher = internals.d;
    const result = dispatcher.f();
    console.log(result || false);
  `)
  assert.ok(replacedBeforeCapture.diagnostics.diagnostics.some((row) => row.id.startsWith('checker/1345/')))
})

test('a tail-tested loop with a truthy numeric literal can repeat', () => {
  const entry = resolve(import.meta.dirname, 'truthy-numeric-tail-loop.ts')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    sourceOverlay: new Map([[entry, 'let count = 0; do { if (++count === 2) break; } while (1); console.log(count)']])
  })
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
})

test('JavaScript calls evaluate surplus arguments to closed functions that ignore them', () => {
  const entry = resolve(import.meta.dirname, 'surplus-js-arguments.js')
  const run = (source) =>
    compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, `export {}; ${source}`]]) })
  const extra = run(`
    function ignore() {}
    const dispatcher = { f: ignore };
    function effect() { console.log("argument"); return 1; }
    dispatcher.f(effect());
    console.log("done");
  `)
  assert.ok(extra.source, JSON.stringify([...extra.diagnostics.diagnostics, ...extra.refusals]))
  const invalidArgument = run('function ignore() {} ignore(Math.pow())')
  assert.ok(invalidArgument.diagnostics.diagnostics.some((row) => row.message.includes('Expected 2 arguments, but got 0.')))
  const replaced = run(`
    function ignore() {}
    function use(value) { console.log(value); }
    const dispatcher = { f: ignore };
    if (Date.now() > 0) dispatcher.f = use;
    dispatcher.f(1);
  `)
  assert.ok(replaced.diagnostics.diagnostics.every((row) => !row.id.startsWith('checker/2554/')))
  assert.ok(replaced.refusals.some((row) => row.key.startsWith('conversion:function-value-dispatch')))
  const omitted = run(`
    function ignore() {}
    function use(value, extra) { console.log(value); if (extra) console.log(extra); }
    const dispatcher = { f: ignore };
    if (Date.now() > 0) dispatcher.f = use;
    dispatcher.f(1);
  `)
  assert.ok(omitted.diagnostics.diagnostics.every((row) => !row.id.startsWith('checker/2554/')))
  assert.ok(omitted.refusals.some((row) => row.key.includes('undefined/owned')))
  const required = run(`
    function ignore() {}
    /** @param {number} value @param {number} extra */
    function use(value, extra) { console.log(value + extra); }
    const dispatcher = { f: ignore };
    if (Date.now() > 0) dispatcher.f = use;
    dispatcher.f(1);
  `)
  assert.ok(required.diagnostics.diagnostics.some((row) => row.id.startsWith('checker/2554/')))
  const typedEntry = resolve(import.meta.dirname, 'surplus-ts-arguments.ts')
  const typed = compile({
    rootFileNames: [typedEntry],
    projectFileName: null,
    sourceOverlay: new Map([[typedEntry, 'export {}; function ignore() {} ignore(1)']])
  })
  assert.ok(typed.diagnostics.diagnostics.some((row) => row.id.startsWith('checker/2554/')))
})

test('an ordinary empty constructor instance test lowers without boxing', () => {
  const entry = resolve(import.meta.dirname, 'constructor-native-instanceof.js')
  const source = 'export {};\n/** @class */ function Empty() {}\nconst item = new Empty(); console.log(item instanceof Empty);'
  const run = (text) => compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, text]]) })
  const valid = run(source)
  assert.ok(valid.source, JSON.stringify([...valid.diagnostics.diagnostics, ...valid.refusals]))
  assert.ok([...valid.graph.operations.values()].some((operation) => operation.ordinaryConstructorInstance === true))
  assert.doesNotMatch(valid.source, /instanceOfDynamicConstructor/)
  const replaced = run(source.replace('console.log', 'Empty.prototype = {}; console.log'))
  assert.ok([...replaced.graph.operations.values()].every((operation) => operation.ordinaryConstructorInstance === undefined))
  const reparented = run(source.replace('console.log', 'Object.setPrototypeOf(item, null); console.log'))
  assert.ok([...reparented.graph.operations.values()].every((operation) => operation.ordinaryConstructorInstance === undefined))
})

test('a proved JavaScript function can receive an own property through an alias', () => {
  const entry = resolve(import.meta.dirname, 'function-alias-own-property.js')
  const run = (text) => compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, `export {}; ${text}`]]) })
  const valid = run('function f() { return 1; } const alias = f; alias.tag = "name"; console.log(f());')
  assert.ok(valid.source, JSON.stringify([...valid.diagnostics.diagnostics, ...valid.refusals]))
  const nested = run('const holder = { f: function () { return 1; } }; holder.f.tag = "name"; console.log(holder.f());')
  assert.match(nested.source ?? JSON.stringify([...nested.diagnostics.diagnostics, ...nested.refusals]), /callableNativeDataSet/)
  const escaped = run('const holder = { f: function () { return 1; } }; console.log(holder); holder.f.tag = "name";')
  assert.equal(escaped.source, null)
  const unknown = run('const alias = 1; alias.tag = "name"; console.log(alias);')
  assert.ok(unknown.diagnostics.diagnostics.some((row) => row.id.startsWith('checker/2339/')))
})

test('omission gives a closed JavaScript parameter native undefined storage with strictNullChecks off', () => {
  const entry = resolve(import.meta.dirname, 'omission-census-probe.js')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: resolve(import.meta.dirname, 'runtime/sloppy-null-field-writer.tsconfig.json'),
    statedModuleSet: true,
    sourceOverlay: new Map([
      [
        entry,
        `export {};
         function sample(value) { return value === undefined ? "absent" : String(value); }
         console.log(sample(2));
         console.log(sample());`
      ]
    ])
  })
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals]))
  assert.match(result.source, /gea::CallableObject<std::string\(gea::Optional<double>\)>/)
})

test('a closed JavaScript method can supply its own default behind an inferred arity error', () => {
  const entry = resolve(import.meta.dirname, 'closed-default-argument.js')
  const run = (initializer) =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      sourceOverlay: new Map([
        [
          entry,
          `export {};
           /** @type {{ render: (value: number, repeat: number) => void }} */
           const target = {
             render(value, repeat${initializer}) { console.log(value * repeat); }
           };
           target.render(3);`
        ]
      ])
    })
  const valid = run(' = 2')
  assert.ok(valid.source, JSON.stringify([...valid.diagnostics.diagnostics, ...valid.refusals]))
  assert.ok(run('').diagnostics.diagnostics.some((row) => row.id.startsWith('checker/2554/')))
})

test('a reused JavaScript for-in binding stores a native string alongside its initializer', () => {
  const entry = resolve(import.meta.dirname, 'reused-for-in-key-probe.js')
  const run = (write) =>
    compile({
      rootFileNames: [entry],
      projectFileName: resolve(import.meta.dirname, 'runtime/sloppy-null-field-writer.tsconfig.json'),
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `export {};
         const props = { name: "hello" };
         let key = false;
         for (key in props) {
           ${write}
           switch (key) { case "name": console.log(props[key]); }
           console.log(key);
         }`
        ]
      ])
    })
  const result = run('')
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals]))
  assert.match(result.source, /gea::TaggedUnion</)
  const root = resolve(import.meta.dirname, '..')
  const binary = resolve(root, `measurements/reused-for-in-key${executableSuffix}`)
  execFileSync('clang++', ['-std=c++20', `-I${resolve(root, 'src/targets/cpp/runtime')}`, '-x', 'c++', '-', '-o', binary], {
    input: `${result.source}\nint main() { __gea_top_level(); }\n`
  })
  assert.equal(execFileSync(binary, { encoding: 'utf8' }).trim().replaceAll('\r\n', '\n'), 'hello\nname')
  assert.ok(run('key = false;').diagnostics.diagnostics.some((row) => row.id.startsWith('checker/2678/')))
})

test('a JavaScript loop reset can create a native counter after an object-valued local', () => {
  const entry = resolve(import.meta.dirname, 'reused-numeric-loop.js')
  const run = (observer) =>
    compile({
      rootFileNames: [entry],
      projectFileName: resolve(import.meta.dirname, 'runtime/sloppy-null-field-writer.tsconfig.json'),
      statedModuleSet: true,
      sourceOverlay: new Map([
        [
          entry,
          `export {};
           function example() {
             let index = { label: "before" };
             console.log(index.label);
             ${observer}
             const rows = ["first", "second"];
             for (index = 0; index < rows.length; index++) console.log(rows[index]);
           }
           example();`
        ]
      ])
    })
  const result = run('')
  assert.ok(result.source, JSON.stringify([...result.diagnostics.diagnostics, ...result.refusals]))
  assert.ok(run('const observe = () => index;').diagnostics.diagnostics.some((row) => row.id.startsWith('checker/2356/')))
})

test('present optional unions and multi-implementor structural views remain native', () => {
  const root = resolve(import.meta.dirname, '..')
  const fixture = resolve(root, 'test/runtime/control-flow-structural-view.ts')
  const result = compile({ rootFileNames: [fixture], projectFileName: null })
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.ok(result.source)
  // PrefixRouter and SuffixRouter leave the program through the `TestRouter`
  // interface, a class-to-interface conversion the reflection census fails
  // closed on, so each struct carries the full dynamic protocol. Its
  // descriptor hook holds exactly one `gea::Value gea_descriptor_value` per
  // struct (records.ts, composed from the read hook since 1d4bf32f4): the
  // reflection protocol's own carrier, not a typed value boxed. Every other
  // boxing signal, including the per-field boxing that commit removed, must
  // still be absent.
  assert.doesNotMatch(result.source, /gea_cpp_value|gea::Value (?!gea_descriptor_value\b)(?:gea_|v\d|b\d)|nativeDynamicGet/)
  // The two routers cross the `TestRouter` interface as a native sum of their
  // own class handles (the printer no longer rebuilds them as structural views).
  assert.match(result.source, /gea::TaggedUnion<gea::Ref<gea_class_decl_\w+>, gea::Ref<gea_class_decl_\w+>>/)

  const binary = resolve(root, `measurements/control-flow-structural-view${executableSuffix}`)
  execFileSync(
    'clang++',
    ['-std=c++20', '-fsanitize=address,undefined', `-I${resolve(root, 'src/targets/cpp/runtime')}`, '-x', 'c++', '-', '-o', binary],
    { input: `${result.source}\nint main() { __gea_top_level(); }\n` }
  )
  assert.equal(execFileSync(binary, { encoding: 'utf8' }), execFileSync(process.execPath, [fixture], { encoding: 'utf8' }))
})
