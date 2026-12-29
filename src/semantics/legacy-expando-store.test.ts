import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { compile } from '../compiler.js'

const run = (body: string) => {
  const entry = resolve('test/fixtures/legacy-member-store.js')
  return compile({
    rootFileNames: [entry],
    projectFileName: null,
    sourceOverlay: new Map([[entry, `export {}; ${body}`]])
  })
}

// Object.hasOwn queries presence without materializing a descriptor. Its
// ordinary nativeDynamicHas default also sees inherited properties, so
// check the explicit own-only flag as well as receiver and key identity.
const assertNativeOwnStore = (source: string | null, key: 'marker' | 'extra') => {
  assert.ok(source)
  const property = `gea::literalPropertyKey<"${key}">()`
  const store = source.split('\n').find((line) => line.includes('gea::nativeDynamicSet(') && line.includes(property))
  assert.ok(store, `missing native store for ${key}`)
  const receiver = /gea::nativeDynamicSet\((\w+),/.exec(store)?.[1]
  assert.ok(receiver)
  assert.match(source, new RegExp(`gea::Ref<gea_record_\\w+> ${receiver};`))
  assert.ok(store.includes(`gea::nativeDynamicSet(${receiver}, ${property},`))
  const lookup = `gea::nativeDynamicHas(${receiver}, ${property}, /* includeExpandoPrototype */ false)`
  assert.ok(source.includes(lookup, source.indexOf(store) + store.length), `missing own-only query for ${receiver}.${key}`)
}

test('JavaScript constructor expando stores and own-property reads use the same native object', () => {
  const result = run(`
    function Dummy() { this.normal = 7 }
    const instance = new Dummy()
    instance.marker = true
    console.log(String(Object.hasOwn(instance, 'marker')))
  `)
  assert.equal(result.diagnostics.clean, true)
  assertNativeOwnStore(result.source, 'marker')
})

test('expando admission preserves an explicit type on the receiver', () => {
  const result = run(`
    function Dummy() { this.normal = 7 }
    /** @type {{ normal: number }} */
    const instance = new Dummy()
    instance.marker = true
  `)
  assert.equal(result.source, null)
  assert.match(result.diagnostics.diagnostics[0]?.message ?? '', /Property 'marker' does not exist/)
})

test('a later constructor assignment can receive an expando when its constructor returns this', () => {
  const result = run(`
    function make() {
      function Legacy(value) { this.fixed = value; return this; }
      return Legacy;
    }
    const Factory = make();
    let instance;
    (instance = new Factory(3), instance.extra = true);
    console.log(String(Object.hasOwn(instance, 'extra')));
  `)
  assert.equal(result.diagnostics.clean, true)
  assertNativeOwnStore(result.source, 'extra')
})

test('a constructor replacement object does not license an expando on the inferred instance', () => {
  const result = run(`
    function Legacy(value) { this.fixed = value; return { other: 1 }; }
    let instance;
    instance = new Legacy(3);
    instance.extra = true;
  `)
  assert.equal(result.source, null)
  assert.match(result.diagnostics.diagnostics[0]?.message ?? '', /Property 'extra' does not exist/)
})

test('a copied prototype method can add a property to its inferred receiver', () => {
  const result = run(`
    const assign = Object.assign;
    function make() {
      /** @param {number} value */
      function Legacy(value) { this.fixed = value; return this; }
      assign(Legacy.prototype, { write: function () { this.extra = true; } });
      return Legacy;
    }
    const Factory = make();
    const instance = new Factory(3);
    console.log(String(instance.fixed));
  `)
  assert.equal(result.diagnostics.clean, true)
  assert.match(result.source ?? '', /nativeDynamicSet\(gea_this, gea::literalPropertyKey<"extra">/)
})
