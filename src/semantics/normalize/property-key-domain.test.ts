import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import {
  createPropertyKeyDomains,
  domainMayNameNumeric,
  privateDirectStringPropertyKeysOf,
  privateStartupObservationBoundary,
  propertyKeyDomainMayStartWith,
  propertyKeyDomainPrefix,
  sourcePrefixedPropertyKey,
  statementCompletionPrecedesRead,
  variableInitializationPrecedesRead
} from './property-key-domain.js'
import { attachSourceCommonJsExportIdentities } from './flow/source-commonjs-exports.js'
import { indexValueFlow } from './flow/value-flow.js'
import { wholeProgram } from './reachability.js'

// Each declaration's initializer is the key expression under test; the
// parameters are typed so the domain reader sees `number` where a JS checker would.
const source = `
declare function publish(callback: () => void): void
publish(earlyRead)
publish(() => { const earlyClosure = moduleKey })
const earlyMethods = { read() { const earlyMethod = moduleKey } }
publish(earlyMethods.read)
const dispatchTable = { direct: deferredRead, inline: () => { const deferredInline = moduleKey } }
const escapedTable = { read: earlyTableRead }
publish(escapedTable.read)
var moduleKey = '__module$' + Math.random()
function earlyRead() { const beforePublication = moduleKey }
function lateRead() { const afterPublication = moduleKey }
function earlyTableRead() { const earlyRecordRead = moduleKey }
function deferredRead() { const deferredRecordRead = moduleKey }
publish(dispatchTable.direct)
publish(dispatchTable.inline)
function forwardLateRead() { lateRead() }
function nestedLateRead() {
  function inner() { const nestedModuleRead = moduleKey }
  inner()
}
publish(forwardLateRead)
publish(nestedLateRead)
publish(() => { const lateClosure = moduleKey })
const lateMethods = {
  read() { const lateMethod = moduleKey },
  get value() { const lateGetter = moduleKey; return lateGetter },
  set value(value: string) { const lateSetter = moduleKey }
}
export function exportedReader() { const exportedKey = moduleKey }
export function bundleFactory(suffix: string) {
  publish(earlyRead)
  var key = '__factory$' + suffix
  function earlyRead() { const earlyFactoryRead = key }
  function lateRead() { const lateFactoryRead = key }
  function forwardLateRead() { lateRead() }
  publish(forwardLateRead)
  publish(() => { const lateFactoryClosure = key })
}
export function readKeys() {
  function readThenReplace(key: unknown) {
    key = 'onPress'
    const beforeReplacement = key
    key = '__cache$shadow'
    const afterReplacement = key
  }
  readThenReplace('__cache$entry')
  function track(key: unknown) { const trackedKey = key }
  track(Math.random() < 0.5 ? 'checked' : 'value')
  function trackMissing(key: unknown) { const maybeMissingKey = key }
  trackMissing(Math.random() < 0.5 ? 'onPress' : null)
  trackMissing(void 0)
  function dispatch(key: unknown) {
    switch (key) {
      case 'html': key = '__proto__'; break
      default: const afterIsolatedWrite = key
    }
  }
  dispatch('field')
  function fallThrough(key: unknown) {
    switch (key) {
      case 'html': key = '__proto__'
      default: const afterReachingWrite = key
    }
  }
  fallThrough('html')

  function open(key: unknown) { const exposedKey = key }
  open('known')
  publish(open)
}
export function reusedLoopBinding(enabled: boolean, bound: number) {
  let index: any = { item: 1 }
  const former = index
  if (enabled) for (index = 0; index < bound; index += 3) {
    const numericLoopKey = index + 1
    if (enabled) index -= 3
  }
  let queue: any = null
  if (enabled) for (queue = Array(bound), index = 0; index < bound; index++) {
    const commaLoopKey = index
    queue[commaLoopKey] = true
  }
  let changed: any = former
  if (enabled) for (changed = 0; changed < bound; changed += 3) {
    const mixedLoopKey = changed + 1
    if (enabled) changed = "slot"
  }
  let captured: any = former
  const replace = () => { captured = "slot" }
  if (enabled) for (captured = 0; captured < bound; captured += 3) {
    replace()
    const capturedLoopKey = captured + 1
  }
}
export function keys(index: number, indexArray: number, name: string, digits: number) {
  const underscore = index + '_' + indexArray
  const plain = index + indexArray
  const stringified = '' + index
  const template = \`\${index}_\${indexArray}\`
  const numericTemplate = \`\${index}.\${digits}\`
  const named = 'key_' + name
  const either = digits ? underscore : plain
  const dashed = index + '-' + indexArray
  const negative = '-' + index
  const exponent = index + 'e+' + digits
  const resources = '__reactResources$' + name
  const events = '__reactEvents$' + name
  const keyed = digits ? resources : events
  const early = hoisted
  var hoisted = '__resource$' + name
  const ready = hoisted
  function nested() { const deferred = hoisted }
  return [underscore, plain, stringified, template, numericTemplate, named, either, dashed, negative, exponent]
}
`

const domainsOf = (text = source, commonJs = false) => {
  const entry = resolve('test/fixtures/property-key-domain.ts')
  const options: ts.CompilerOptions = { strict: true, target: ts.ScriptTarget.ES2022, noEmit: true }
  const host = ts.createCompilerHost(options, true)
  const getSourceFile = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, onError, fresh) =>
    resolve(name) === resolve(entry)
      ? ts.createSourceFile(name, text, version, true, ts.ScriptKind.TS)
      : getSourceFile(name, version, onError, fresh)
  const program = ts.createProgram({ rootNames: [entry], options, host })
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)!
  const flow = indexValueFlow(checker, [file], wholeProgram)
  if (commonJs) attachSourceCommonJsExportIdentities(flow, { scopes: new Set([file]), values: new Map(), publications: new Map() })
  const domains = createPropertyKeyDomains(checker, flow, () => true)
  const initializers = new Map<string, ts.Expression>()
  const walk = (node: ts.Node): void => {
    if (
      (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node) || ts.isParameter(node)) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    )
      initializers.set(node.name.text, node.initializer)
    ts.forEachChild(node, walk)
  }
  walk(file)
  return {
    completionSweep: (names: readonly string[]) => {
      let referenceScans = 0
      const measuredFlow = {
        ...flow,
        referencesToDeclaration: (declaration: ts.Node) => {
          referenceScans++
          return flow.referencesToDeclaration(declaration)
        }
      }
      const answers = file.statements
        .filter(ts.isIfStatement)
        .map((statement) => names.map((name) => statementCompletionPrecedesRead(checker, measuredFlow, statement, initializers.get(name)!)))
      return { answers, referenceScans }
    },
    startupBoundary: (name: string) => privateStartupObservationBoundary(checker, flow, initializers.get(name)!)?.getText(),
    domain: (name: string) => domains.of(initializers.get(name)!),
    directStringKeys: (name: string) => privateDirectStringPropertyKeysOf(checker, flow, initializers.get(name)!),
    prefix: (name: string) => sourcePrefixedPropertyKey(checker, flow, initializers.get(name)!),
    initializationPrecedes: (name: string, observation: string) => {
      const declaration = initializers.get(name)?.parent
      const read = initializers.get(observation)
      assert.ok(declaration && ts.isVariableDeclaration(declaration) && read)
      return variableInitializationPrecedesRead(checker, flow, declaration, read)
    },
    completionPrecedes: (name: string) => {
      const statement = file.statements.find(ts.isIfStatement)
      const read = initializers.get(name)
      assert.ok(statement && read)
      return statementCompletionPrecedesRead(checker, flow, statement, read)
    }
  }
}

const numericDomainsOf = () => {
  const { domain } = domainsOf()
  return (name: string) => domainMayNameNumeric(domain(name))
}

test('passive class creation does not enter a constructor or method before module initialization', () => {
  const check = (early = '', members = '', decoration = '') =>
    domainsOf(`
      export {};
      declare function publish(factory: unknown): void;
      declare function complete(): void;
      declare function decorate(value: unknown): void;
      ${decoration}
      class Root {
        constructor() { const constructorRead = 1; }
        run() { const methodRead = 2; }
        ${members}
      }
      ${early}
      if (true) complete();
      new Root().run();
    `)
  const late = check()
  assert.equal(late.completionPrecedes('constructorRead'), true)
  assert.equal(late.completionPrecedes('methodRead'), true)
  assert.equal(check('new Root().run();').completionPrecedes('methodRead'), false)
  assert.equal(check('publish(Root);').completionPrecedes('constructorRead'), false)
  assert.equal(check('', 'static early = publish(this);').completionPrecedes('methodRead'), false)
  assert.equal(check('', '[String(publish(Root))]() {}').completionPrecedes('methodRead'), false)
  assert.equal(check('', '', '@decorate').completionPrecedes('methodRead'), false)
})

test('computed host keys retain their prefix through aliases and joins', () => {
  const { domain } = domainsOf()
  assert.equal(propertyKeyDomainPrefix(domain('resources')), '__reactResources$')
  assert.equal(propertyKeyDomainPrefix(domain('events')), '__reactEvents$')
  assert.equal(propertyKeyDomainPrefix(domain('keyed')), '__react')
  assert.equal(propertyKeyDomainPrefix(domain('underscore')), '')
})

test('a numeric loop reset excludes prior values only while its updates stay numeric', () => {
  const { domain } = domainsOf()
  assert.equal(domain('numericLoopKey').kind, 'number')
  assert.equal(domain('commaLoopKey').kind, 'number')
  assert.notEqual(domain('mixedLoopKey').kind, 'number')
  assert.notEqual(domain('capturedLoopKey').kind, 'number')
})

test('a prefixed var read excludes undefined only where the declaration precedes it in the same activation', () => {
  const { prefix } = domainsOf()
  assert.deepEqual(prefix('early'), { prefix: '__resource$', possiblyUndefined: true })
  assert.deepEqual(prefix('ready'), { prefix: '__resource$', possiblyUndefined: false })
  assert.deepEqual(prefix('deferred'), { prefix: '__resource$', possiblyUndefined: true })
  assert.deepEqual(prefix('beforePublication'), { prefix: '__module$', possiblyUndefined: true })
  assert.deepEqual(prefix('afterPublication'), { prefix: '__module$', possiblyUndefined: false })
  assert.deepEqual(prefix('exportedKey'), { prefix: '__module$', possiblyUndefined: true })
  assert.deepEqual(prefix('earlyClosure'), { prefix: '__module$', possiblyUndefined: true })
  assert.deepEqual(prefix('lateClosure'), { prefix: '__module$', possiblyUndefined: false })
  assert.deepEqual(prefix('earlyMethod'), { prefix: '__module$', possiblyUndefined: true })
  assert.deepEqual(prefix('earlyRecordRead'), { prefix: '__module$', possiblyUndefined: true })
  assert.deepEqual(prefix('deferredRecordRead'), { prefix: '__module$', possiblyUndefined: false })
  assert.deepEqual(prefix('deferredInline'), { prefix: '__module$', possiblyUndefined: false })
  assert.deepEqual(prefix('lateMethod'), { prefix: '__module$', possiblyUndefined: false })
  assert.deepEqual(prefix('lateGetter'), { prefix: '__module$', possiblyUndefined: false })
  assert.deepEqual(prefix('lateSetter'), { prefix: '__module$', possiblyUndefined: false })
  assert.deepEqual(prefix('nestedModuleRead'), { prefix: '__module$', possiblyUndefined: false })
})

test('a factory key is initialized before a nested reader published after the store', () => {
  const { prefix } = domainsOf()
  assert.deepEqual(prefix('earlyFactoryRead'), { prefix: '__factory$', possiblyUndefined: true })
  assert.deepEqual(prefix('lateFactoryRead'), { prefix: '__factory$', possiblyUndefined: false })
  assert.deepEqual(prefix('lateFactoryClosure'), { prefix: '__factory$', possiblyUndefined: false })
})

test('a switch clause initializer precedes later reads in the same activation and clause', () => {
  const { initializationPrecedes } = domainsOf(`
    export function visit(tag: number, frame: { state: object }) {
      switch (tag) {
        case 5:
          const before = parent
          var parent = frame.state, sameStatement = parent
          if (tag) { const direct = parent }
          const deferred = () => { const captured = parent }
        case 6:
          const otherClause = parent
          break
        default:
          var fallback = frame.state
          const sameDefault = fallback
      }
    }
  `)
  assert.equal(initializationPrecedes('parent', 'direct'), true)
  assert.equal(initializationPrecedes('parent', 'sameStatement'), true)
  assert.equal(initializationPrecedes('fallback', 'sameDefault'), true)
  assert.equal(initializationPrecedes('parent', 'before'), false)
  assert.equal(initializationPrecedes('parent', 'otherClause'), false)
  assert.equal(initializationPrecedes('parent', 'captured'), false)
})

test('a module statement completes before callbacks first published by a later statement', () => {
  const flag = 'let flag = false;'
  const update = 'if (true) flag = true;'
  const read = 'function read() { const observed = flag; }'
  const publish = 'exports.read = () => read();'
  const register = 'register(read);'
  const after = (statements: string[], commonJs = true) => domainsOf(statements.join('\n'), commonJs).completionPrecedes('observed')
  assert.equal(after([flag, read, update, publish]), true)
  assert.equal(after([flag, read, publish, update]), false)
  assert.equal(after([flag, read, update, register]), true)
  assert.equal(after([flag, read, register, update]), false)
  assert.equal(after([flag, `export ${read}`, update], false), false)
})

test('direct startup entry bounds can be reused across statements and body reads', () => {
  const count = 64
  const depth = 24
  const chain = Array.from({ length: depth - 1 }, (_, index) => `function entry${index}() { entry${index + 1}() }`).join('\n')
  const boundaries = Array.from({ length: count }, () => 'if (true) complete()').join('\n')
  const fixture = (early = '', publication = '', latest = 'entry0()') =>
    domainsOf(`
    export {};
    declare function complete(): void;
    declare function expose(callback: unknown): void;
    ${chain}
    function entry${depth - 1}() { const first = complete; const second = complete }
    ${early}
    ${publication}
    ${boundaries}
    ${latest}
  `)
  const names = ['first', 'second']
  const result = fixture().completionSweep(names)
  assert.deepEqual(
    result.answers,
    Array.from({ length: count }, () => [true, true])
  )
  assert.equal(result.referenceScans, depth)
  assert.deepEqual(fixture('entry0()').completionSweep(names).answers[0], [false, false])
  assert.deepEqual(fixture('', 'expose(entry0)').completionSweep(names).answers[0], [false, false])
  assert.deepEqual(fixture('new entry0()').completionSweep(names).answers[0], [false, false])
})

test('a cached startup boundary for a function body does not cover nested class fields or defaults', () => {
  const { startupBoundary } = domainsOf(`
    export {};
    const data = { value: 1 }
    function enter(defaultValue = data.value) {
      const body = data.value
      class Nested {
        deferred = data.value
      }
      return Nested
    }
    const Constructor = enter()
    new Constructor()
  `)
  assert.equal(startupBoundary('body'), 'const Constructor = enter()')
  assert.equal(startupBoundary('deferred'), undefined)
  assert.equal(startupBoundary('defaultValue'), undefined)
})

test('a private key parameter retains the literal domains of its complete direct calls', () => {
  const { domain } = domainsOf()
  const tracked = domain('trackedKey')
  assert.equal(propertyKeyDomainMayStartWith(tracked, 'checked'), true)
  assert.equal(propertyKeyDomainMayStartWith(tracked, 'value'), true)
  assert.equal(propertyKeyDomainMayStartWith(tracked, '__cache$'), false)
  assert.equal(propertyKeyDomainMayStartWith(domain('exposedKey'), '__cache$'), true)
  assert.equal(propertyKeyDomainMayStartWith(domain('afterIsolatedWrite'), '__proto__'), false)
  assert.equal(propertyKeyDomainMayStartWith(domain('afterIsolatedWrite'), 'field'), true)
  assert.equal(propertyKeyDomainMayStartWith(domain('afterReachingWrite'), '__proto__'), true)
})

test('direct string keys come from closed caller values rather than asserted types', () => {
  const check = (source: string) => domainsOf(source).directStringKeys('reflectedKey')
  const caller = `const valueField = Math.random() > 0.5 ? 'checked' : 'value'; track(valueField);`
  const track = `function track(key: unknown) { const reflectedKey = key; }`
  assert.deepEqual(check(`export {}; ${track} ${caller}`), ['checked', 'value'])
  assert.equal(check(`export ${track} ${caller}`), null)
  assert.equal(check(`export {}; ${track} ${caller} opaque(track);`), null)
  assert.equal(check(`export {}; ${track} track(opaque() as 'checked');`), null)
  assert.equal(check(`export {}; ${track} ${caller} track({ toString() { return 'checked' } });`), null)
})
test('key domains use the store that reaches a read of a reused binding', () => {
  const { domain } = domainsOf()
  assert.equal(propertyKeyDomainPrefix(domain('beforeReplacement')), 'onPress')
  assert.equal(propertyKeyDomainPrefix(domain('afterReplacement')), '__cache$shadow')
})

test('nullish key alternatives do not admit an unrelated prefix', () => {
  const { domain } = domainsOf()
  const key = domain('maybeMissingKey')
  assert.equal(propertyKeyDomainMayStartWith(key, 'null'), true)
  assert.equal(propertyKeyDomainMayStartWith(key, 'undefined'), true)
  assert.equal(propertyKeyDomainMayStartWith(key, 'onPress'), true)
  assert.equal(propertyKeyDomainMayStartWith(key, '__cache$'), false)
})

test('a concatenation with an interior piece no canonical numeric string contains cannot name a numeric key', () => {
  const mayNameNumeric = numericDomainsOf()
  // A cache key of two numbers around an underscore.
  assert.equal(mayNameNumeric('underscore'), false)
  assert.equal(mayNameNumeric('template'), false)
  assert.equal(mayNameNumeric('named'), false)
})

test('a concatenation whose every spelled piece can sit inside a numeric string still may name one', () => {
  const mayNameNumeric = numericDomainsOf()
  assert.equal(mayNameNumeric('plain'), true)
  assert.equal(mayNameNumeric('stringified'), true)
  assert.equal(mayNameNumeric('numericTemplate'), true)
  assert.equal(mayNameNumeric('negative'), true)
  assert.equal(mayNameNumeric('exponent'), true)
  // Over-approximated on purpose: `-` sits inside `-1`, so the alphabet test alone cannot refuse `1-2`.
  assert.equal(mayNameNumeric('dashed'), true)
})

test('a branching key may name a numeric key when either branch may', () => {
  assert.equal(numericDomainsOf()('either'), true)
})
