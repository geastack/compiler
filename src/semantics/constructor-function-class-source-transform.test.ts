import assert from 'node:assert/strict'
import { test } from 'node:test'
import ts from 'typescript'
import {
  constructorFunctionClassSourceTransform as transform,
  prototypeFunctionInstallOf
} from './constructor-function-class-source-transform.js'

test('a prototype assignment chain describes one function allocation and right-to-left stores', () => {
  const parse = (text: string) => ts.createSourceFile('legacy.js', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const file = parse('HydrationRoot.prototype.render = (Root.prototype.render = function () { return this.value });')
  const install = prototypeFunctionInstallOf(file.statements[0]!)
  assert.ok(install)
  assert.deepEqual(install.targets, [
    { className: 'Root', name: 'render' },
    { className: 'HydrationRoot', name: 'render' }
  ])
  assert.equal(install.value.getText(file), 'function () { return this.value }')
  assert.equal(prototypeFunctionInstallOf(parse('Root.prototype.render = other.render = function () {};').statements[0]!), null)
})

test('a strict wrapper retains prototype stores at their original execution point', () => {
  const input = `export {};
    (() => {
      function Local(value) { this.value = value }
      function make() { return new Local(42).read() }
      const dispatch = { make: () => { function invoke() { return make() } return invoke() } };
      Local.prototype.read = function () { return this.value };
      return dispatch.make();
    })()`
  const output = transform({ fileName: 'wrapper.js', text: input })
  assert.ok(output)
  assert.equal(syntaxErrors(output), 0)
  assert.match(output, /class Local/)
  assert.match(output, /@geaDeferredPrototypeInstall/)
  assert.match(output, /Local\.prototype\.read = function/)
  assert.equal(transform({ fileName: 'wrapper.js', text: input.replace('export {};', '') }), null)
  assert.equal(
    transform({ fileName: 'wrapper.js', text: input.replace('Local.prototype.read =', 'dispatch.make(); Local.prototype.read =') }),
    null
  )
})

test('shared prototype methods keep their original stores and get deferred class slots', () => {
  const install = 'HydrationRoot.prototype.render = Root.prototype.render = function () { return this.value };'
  const constructors = 'function Root(value) { this.value = value }\nfunction HydrationRoot(value) { this.value = value }'
  const input = `"use strict";\n${constructors}\n${install}\nconst root = new Root(1);`
  const output = transform({ fileName: 'legacy.js', text: input })
  assert.ok(output)
  assert.equal(syntaxErrors(output), 0)
  assert.equal(output.match(/@geaDeferredPrototypeInstall/g)?.length, 2)
  assert.match(output, /HydrationRoot\.prototype\.render = Root\.prototype\.render = \/\*\* @this \{Root \| HydrationRoot\} \*\/ function/)
  assert.equal(transform({ fileName: 'legacy.js', text: `"use strict";\n${constructors}\nconst root = new Root(1);\n${install}` }), null)
})

test('a strict CommonJS factory rewrites both owners of its shared prototype methods', () => {
  const input = `export {};
    const factory = exports => {
      function Root(value) { this.value = value }
      function HydrationRoot(value) { this.value = value }
      HydrationRoot.prototype.render = Root.prototype.render = function () { this.value++ };
      HydrationRoot.prototype.read = function () { return this.value };
      exports.createRoot = value => new Root(value);
      exports.hydrateRoot = value => new HydrationRoot(value);
    };`
  const output = transform({ fileName: 'wrapper.js', text: input })
  assert.ok(output)
  assert.equal(syntaxErrors(output), 0)
  assert.match(output, /class Root/)
  assert.match(output, /class HydrationRoot/)
  assert.equal(output.match(/@geaDeferredPrototypeInstall/g)?.length, 3)
  assert.equal(output.match(/this\.value\+\+/g)?.length, 1)
  assert.match(output, /HydrationRoot\.prototype\.render = Root\.prototype\.render = \/\*\* @this \{Root \| HydrationRoot\} \*\/ function/)
  assert.match(output, /HydrationRoot\.prototype\.read = function/)
  const prematureExport = input
    .replace('exports.createRoot = value => new Root(value);', '')
    .replace('HydrationRoot.prototype.render', 'exports.createRoot = value => new Root(value);\nHydrationRoot.prototype.render')
  assert.equal(transform({ fileName: 'wrapper.js', text: prematureExport }), null)
})

test('void shared prototypes leave the implementation at the original store', () => {
  const output = transform({
    fileName: 'legacy.js',
    text: `
      'use strict';
      function Root(value) { this.value = value }
      function HydrationRoot(value) { this.value = value }
      HydrationRoot.prototype.render = Root.prototype.render = /** @param {number} next */ function (next) { this.value = next };
      new Root(1).render(2);
    `
  })
  assert.ok(output)
  assert.equal(output.match(/render\(next\) \{\}/g)?.length, 2)
  assert.equal(output.match(/this\.value = next/g)?.length, 1)
  const file = ts.createSourceFile('legacy.js', output, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const install = file.statements.map(prototypeFunctionInstallOf).find((candidate) => candidate?.targets.length === 2)
  assert.ok(install)
  assert.ok(ts.getJSDocThisTag(install.value))
  assert.equal(ts.getJSDocTags(install.value).filter(ts.isJSDocParameterTag).length, 1)
  for (const owner of file.statements.filter(ts.isClassDeclaration)) {
    const method = owner.members.find(ts.isMethodDeclaration)!
    assert.equal(ts.getJSDocTags(method).filter(ts.isJSDocParameterTag).length, 1)
  }
})

const syntaxErrors = (text: string): number => {
  const file = ts.createSourceFile('out.js', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  return (file as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics.length
}

test('a guarded constructor becomes a class plus the factory its plain calls meant', () => {
  const text = [
    'module.exports = Pager',
    '',
    'function Pager (pageSize, opts) {',
    '  if (!(this instanceof Pager)) return new Pager(pageSize, opts)',
    '  this.pageSize = pageSize || 1024',
    '}',
    '',
    'Pager.prototype.get = function (i) {',
    '  return new Page(i, this.pageSize)',
    '}',
    '',
    'function Page (i, size) {',
    '  this.offset = i * size',
    '}',
    ''
  ].join('\n')
  const actual = transform({ fileName: 'index.js', text })!
  assert.equal(syntaxErrors(actual), 0)
  assert.match(actual, /^class Pager\$class \{\n {2}constructor\(pageSize, opts\) \{\n {2}this\.pageSize = pageSize \|\| 1024\n\}/)
  assert.match(actual, /get\(i\) \{\n {2}return new Page\(i, this\.pageSize\)\n\}/)
  assert.match(actual, /function Pager\(pageSize, opts\) \{\n {2}return new Pager\$class\(pageSize, opts\)\n\}/)
  assert.doesNotMatch(actual, /prototype|instanceof/)
  // `Page` has no prototype members; it is left to the checker's own constructor inference.
  assert.match(actual, /function Page \(i, size\)/)
})

test('an unguarded constructor keeps its name, and constructions in the file keep naming it', () => {
  const text = [
    '"use strict"',
    'var b = new Box(1)',
    'function Box (v) { this.v = v }',
    'Box.prototype.twice = function () { return this.v * 2 }'
  ].join('\n')
  const actual = transform({ fileName: 'box.js', text })!
  assert.equal(syntaxErrors(actual), 0)
  assert.ok(actual.startsWith('"use strict"\nclass Box {'))
  assert.match(actual, /var b = new Box\(1\)/)
  assert.match(actual, /twice\(\) \{ return this\.v \* 2 \}/)
})

test('a guarded constructor renames constructions and instanceof checks elsewhere in the file', () => {
  const text = [
    'function Bits (o) { if (!(this instanceof Bits)) return new Bits(o); this.o = o }',
    'Bits.prototype.get = function () { return this.o }',
    'function make () { return new Bits(1) }',
    'function is (x) { return x instanceof Bits }'
  ].join('\n')
  const actual = transform({ fileName: 'bits.js', text })!
  assert.match(actual, /return new Bits\$class\(1\)/)
  assert.match(actual, /x instanceof Bits\$class/)
})

test('uses the class cannot state leave the file as written', () => {
  for (const text of [
    // An unguarded constructor called without `new`.
    'function F () { this.a = 1 }\nF.prototype.m = function () {}\nF()',
    // A prototype data value.
    'function F () {}\nF.prototype.m = function () {}\nF.prototype.kind = 1',
    // `F.prototype` read elsewhere.
    'function F () {}\nF.prototype.m = function () {}\nvar p = F.prototype',
    // `F` as a value: inheritance, static members, passed on.
    'function F () {}\nF.prototype.m = function () {}\nutil.inherits(F, Base)',
    'function F () {}\nF.prototype.m = function () {}\nF.create = function () {}',
    // A constructor returning a value.
    'function F () { return {} }\nF.prototype.m = function () {}',
    // A method reading its own function name.
    'function F () {}\nF.prototype.m = function m () { return m }',
    // Assigned twice.
    'function F () {}\nF.prototype.m = function () {}\nF.prototype.m = function () {}'
  ])
    assert.equal(transform({ fileName: 'f.js', text }), null, text)
})

test('TypeScript files are left alone', () => {
  assert.equal(transform({ fileName: 'f.ts', text: 'function F () {}\nF.prototype.m = function () {}' }), null)
})
