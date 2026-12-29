import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { indexValueFlow } from './value-flow.js'
import { wholeProgram } from '../reachability.js'
import { attachStatedModuleSet } from './targets.js'
import type { ValueFlowIndex } from './model.js'
import {
  computedKeySetOf,
  computedKeySetVerdictOf,
  lexicalComputedKeySetOf,
  type ComputedKeySetAuthority,
  type ComputedKeySetVerdict
} from './computed-key-set.js'
import { attachDeferredIntrinsicProtocolLedger, createDeferredIntrinsicProtocolLedger } from '../deferred-intrinsic-protocols.js'
import { censusArgumentsObjects } from '../arguments-objects.js'
import { closedCallableAuthorityOf } from './callable-reach.js'
import { sourceValueSessionOf } from './source-value-session.js'
import { sourceRecordDataWritePlanOf } from './source-record-data.js'
import { privateDirectOrdinaryRecordOriginsOf } from '../property-key-domain.js'

const originAuthorityOf = (checker: ts.TypeChecker, flow: ValueFlowIndex): ComputedKeySetAuthority => {
  const argumentsByFile = new Map<ts.SourceFile, ReturnType<typeof censusArgumentsObjects>>()
  return closedCallableAuthorityOf(
    checker,
    flow,
    (expression) => checker.getTypeAtLocation(expression),
    (declaration) => {
      const file = declaration.getSourceFile()
      let census = argumentsByFile.get(file)
      if (!census) argumentsByFile.set(file, (census = censusArgumentsObjects(checker, [file])))
      return census.usesByOwner.get(declaration)
    }
  )
}

const programOf = (entry: string, source: string, js: boolean) => {
  // The probed library is imported by absolute path under `node_modules`,
  // which TypeScript treats as an external library: its JavaScript loads only within
  // `maxNodeModuleJsDepth`.
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    maxNodeModuleJsDepth: 64,
    allowJs: true,
    types: []
  }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === resolve(entry)
      ? ts.createSourceFile(name, source, version, true, js ? ts.ScriptKind.JS : ts.ScriptKind.TS)
      : original(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const checker = program.getTypeChecker()
  const files = program.getSourceFiles().filter((file) => !file.isDeclarationFile)
  const flow = indexValueFlow(checker, files, wholeProgram)
  // The frontend states the module set of every compiled module graph
  // (`frontend.ts`), which is what lets an export's importers be enumerated.
  // Without it every exported binding is open -- a library's exported
  // configuration record among them -- and the real-app-shaped probe below would refuse
  // for a reason the real program never has.
  attachStatedModuleSet(flow, { files, entries: [program.getSourceFile(entry)!], reachable: wholeProgram })
  return { program, checker, flow, file: program.getSourceFile(entry)! }
}

/** The key of the LAST element access spelled on `receiver`. */
const keyOf = (file: ts.SourceFile, receiver: string): ts.Expression => {
  let found: ts.Expression | undefined
  const visit = (node: ts.Node): void => {
    if (ts.isElementAccessExpression(node) && node.expression.getText(file) === receiver) found = node.argumentExpression
    ts.forEachChild(node, visit)
  }
  visit(file)
  assert.ok(found, receiver)
  return found
}

type Intrinsics = ComputedKeySetAuthority['intrinsicIntact'] | null
const PRELUDE =
  'declare const target: Record<string, number>; declare const dynamicKey: string; declare function external(value: unknown): void;\n'

const shown = (verdict: ComputedKeySetVerdict): readonly string[] | string =>
  verdict.kind === 'keys' ? [...verdict.keys].sort() : `refused:${verdict.reason}`

const keySet = (source: string, options: { js?: boolean; receiver?: string; intrinsics?: Intrinsics } = {}): readonly string[] | string => {
  const js = options.js ?? false
  const { checker, flow, file } = programOf(
    resolve(`test/fixtures/computed-key-set.${js ? 'js' : 'ts'}`),
    js ? source : PRELUDE + source,
    js
  )
  const intrinsics = options.intrinsics === undefined ? () => true : options.intrinsics
  // Internal authority queries also contribute obligations. Capture the whole
  // proof, as normalization does, rather than authorizing only the outer query.
  const ledger = intrinsics ? createDeferredIntrinsicProtocolLedger() : null
  if (ledger) attachDeferredIntrinsicProtocolLedger(flow, ledger)
  const authority: ComputedKeySetAuthority = {
    ...originAuthorityOf(checker, flow),
    ...(intrinsics ? { intrinsicIntact: intrinsics } : {})
  }
  const query = () => computedKeySetVerdictOf(checker, flow, keyOf(file, options.receiver ?? 'target'), authority)
  if (!ledger) return shown(query())
  const captured = ledger.capture(query)
  if (captured.value.kind === 'keys') {
    for (const requirement of captured.requirements) {
      if (requirement.intrinsic === 'Object' || requirement.intrinsic === 'Array')
        assert.ok(intrinsics?.(requirement.intrinsic, requirement.member, requirement.location), 'undischarged intrinsic obligation')
    }
  }
  return shown(captured.value)
}

const FOR_IN = 'for (const key in values) target[key] = 1;'

test('literal keys, their conditionals and their closed bindings are the set', () => {
  assert.deepEqual(keySet(`target['a'] = 1;`), ['a'])
  assert.deepEqual(keySet(`target[1.0] = 1;`), ['1'])
  assert.deepEqual(keySet(`declare const flag: boolean; const key = flag ? 'a' : 'b'; target[key] = 1;`), ['a', 'b'])
  assert.deepEqual(keySet(`let key = 'a'; key = 'b'; target[key] = 1;`), ['a', 'b'])
  assert.deepEqual(keySet(`function put(key) { target[key] = 1 } put('x'); put('y');`), ['x', 'y'])
})

test('a lexical key proof retains paired switch arguments, unknown selectors and fallthrough', () => {
  const { checker, flow, file } = programOf(
    resolve('test/fixtures/computed-key-set.ts'),
    `export {};
    declare const target: Record<string, number>;
    declare const selector: string;
    function write(key, branch) {
      switch (branch) {
        case 'exit': return;
        case 'fall': ;
        case 'write': target[key] = 1; break;
        default: break;
      }
    }
    write('excluded', 'exit'); write('falling', 'fall');
    write('known', 'write'); write('unknown', selector); write('other', 'missing');`,
    false
  )
  const ledger = createDeferredIntrinsicProtocolLedger()
  attachDeferredIntrinsicProtocolLedger(flow, ledger)
  const session = sourceValueSessionOf(checker, flow)
  const authority: ComputedKeySetAuthority = {
    ...originAuthorityOf(checker, flow),
    directParameterSourcesAt: (parameter, use) => session.directParameterSourcesAt(parameter, use),
    parameterValuesOf: () => assert.fail('the lexical key proof opened the full parameter graph')
  }
  const names = ledger.capture(() => computedKeySetOf(checker, flow, keyOf(file, 'target'), authority)).value
  assert.deepEqual(names && [...names].sort(), ['falling', 'known', 'unknown'])
})

test('a lexical mutator key proof follows a private conditional local into a forwarded formal', () => {
  const keysFor = (extra: string) => {
    const { checker, flow, file } = programOf(
      resolve('test/fixtures/computed-key-set.ts'),
      `export {};
      declare const target: object;
      declare const enabled: boolean;
      declare function opaque(): string;
      function install(node, key) { Object.defineProperty(node, key, { value: 1 }); }
      function track(node, test) {
        const field = test ? 'checked' : 'value';
        install(node, field);
      }
      track(target, enabled);
      ${extra}`,
      false
    )
    const install = file.statements.find(
      (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name?.text === 'install'
    )!
    const body = install.body!.statements[0]!
    assert.ok(ts.isExpressionStatement(body) && ts.isCallExpression(body.expression))
    const key = body.expression.arguments[1]!
    const ledger = createDeferredIntrinsicProtocolLedger()
    attachDeferredIntrinsicProtocolLedger(flow, ledger)
    const session = sourceValueSessionOf(checker, flow)
    const authority: ComputedKeySetAuthority = {
      ...originAuthorityOf(checker, flow),
      directParameterSourcesAt: (parameter, use) => session.directParameterSourcesAt(parameter, use),
      parameterValuesOf: () => assert.fail('the lexical key proof opened the full parameter graph')
    }
    const keys = ledger.capture(() => lexicalComputedKeySetOf(checker, flow, key, authority)).value
    return keys && [...keys].sort()
  }
  assert.deepEqual(keysFor(''), ['checked', 'value'])
  assert.deepEqual(keysFor("install(target, '__proto__')"), ['__proto__', 'checked', 'value'])
  assert.equal(keysFor('install(target, opaque())'), null)
})

test('a raw direct key operand preserves the loop binding and falls back on a later write', () => {
  const keyNames = (store: string) => {
    const { checker, flow, file } = programOf(
      resolve('test/fixtures/computed-key-set.ts'),
      `export {};
      declare const target: Record<string, number>;
      function write(key) { target[key] = 1; }
      function forward(style, branch) {
        switch (branch) {
          case 'enter': for (var key in style) { ${store} write(key); } break;
        }
      }
      forward({ alpha: 0 }, 'enter'); forward({ beta: 0 }, 'enter'); forward('other', 'exit');`,
      false
    )
    const ledger = createDeferredIntrinsicProtocolLedger()
    attachDeferredIntrinsicProtocolLedger(flow, ledger)
    const session = sourceValueSessionOf(checker, flow)
    let fallbacks = 0
    const exact = originAuthorityOf(checker, flow)
    const authority: ComputedKeySetAuthority = {
      ...exact,
      directParameterSourcesAt: (parameter, use) => session.directParameterSourcesAt(parameter, use),
      parameterValuesOf: (parameter, use, purpose) => {
        fallbacks++
        return exact.parameterValuesOf(parameter, use, purpose)
      }
    }
    const proof = ledger.capture(() => computedKeySetOf(checker, flow, keyOf(file, 'target'), authority))
    return { names: proof.value && [...proof.value].sort(), fallbacks, requirements: proof.requirements }
  }
  const projected = keyNames('')
  assert.deepEqual(projected.names, ['alpha', 'beta'])
  assert.equal(projected.fallbacks, 0)
  assert.ok(projected.requirements.some(({ intrinsic }) => intrinsic === 'Object'))
  const modified = keyNames("key = 'replacement';")
  assert.ok(modified.fallbacks > 0)
  assert.ok(modified.names === null || modified.names.includes('replacement'))
})

test('a forwarded nullish for-in source contributes no keys without an inherited lookup', () => {
  const loop = 'function scan(source) { for (const key in source) target[key] = 1; }'
  assert.deepEqual(keySet(`${loop} scan(null); scan(void 0);`, { intrinsics: () => false }), [])
  assert.deepEqual(keySet(`${loop} scan(null); scan({ present: true });`), ['present'])
  const opaque = keySet(`${loop} declare function open(): object; scan(null); scan(open());`)
  assert.equal(typeof opaque, 'string')
  assert.ok(String(opaque).startsWith('refused:'))
})

test('record descriptor inference keeps the payload paired with the selected sibling parameter', () => {
  const { checker, flow, file } = programOf(
    resolve('test/fixtures/computed-key-set.ts'),
    `export {};
    function install(payload, branch) {
      switch (branch) {
        case 'data': payload.updated = true; break;
        case 'other': break;
      }
    }
    install({ updated: false }, 'data'); install('not a record', 'other');`,
    false
  )
  let receiver: ts.Expression | undefined
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'updated') receiver = node.expression
    ts.forEachChild(node, visit)
  }
  visit(file)
  assert.ok(receiver)
  const ledger = createDeferredIntrinsicProtocolLedger()
  attachDeferredIntrinsicProtocolLedger(flow, ledger)
  const previous = process.env.GEA_SOLVER_LEXICAL_KEY_SOURCES
  process.env.GEA_SOLVER_LEXICAL_KEY_SOURCES = '1'
  try {
    const authority = originAuthorityOf(checker, flow)
    const plan = ledger.capture(() => sourceRecordDataWritePlanOf(flow, receiver!, 'updated', authority)).value
    assert.deepEqual(
      plan?.roots.map((root) => root.getText()),
      ['{ updated: false }']
    )
    assert.equal(plan?.needsDefaultPrototype, false)
  } finally {
    if (previous === undefined) delete process.env.GEA_SOLVER_LEXICAL_KEY_SOURCES
    else process.env.GEA_SOLVER_LEXICAL_KEY_SOURCES = previous
  }
})

test('record descriptor inference follows closed forwarding without a value solve', () => {
  const origins = (extra: string) => {
    const { checker, flow, file } = programOf(
      resolve('test/fixtures/computed-key-set.ts'),
      `export {};
      function install(target) { target.updated = true; }
      function relay(value) { install(value); }
      function forward(value) { relay(value); }
      forward({ updated: false }); ${extra}`,
      false
    )
    const install = file.statements.find(ts.isFunctionDeclaration)!
    const statement = install.body!.statements[0] as ts.ExpressionStatement
    const access = (statement.expression as ts.BinaryExpression).left as ts.PropertyAccessExpression
    const proof = privateDirectOrdinaryRecordOriginsOf(checker, flow, install.parameters[0]!, access.expression as ts.Identifier)
    return proof?.map((record) => record.getText()) ?? null
  }
  assert.deepEqual(origins(''), ['{ updated: false }'])
  assert.equal(origins("forward('external');"), null)
  assert.equal(origins('export { forward };'), null)
})

test('a key the checker and the flow disagree on, or one the flow cannot bound, refuses', () => {
  assert.equal(keySet(`const key = 'a' as 'b'; target[key] = 1;`), 'refused:key-checker-flow-disagree')
  assert.equal(keySet(`let key: string; key = 'a'; target[key] = 1;`), 'refused:key-binding-uninitialized')
  assert.equal(keySet(`target[dynamicKey] = 1;`), 'refused:key-binding-uninitialized')
  assert.equal(keySet(`for (var key in { a: 1 }) target[key] = 1;`), 'refused:key-binding-var')
  assert.equal(keySet(`export function put(key) { target[key] = 1 } put('x');`), 'refused:key-parameter-open')
  assert.equal(keySet(`let key = 'a'; key += 'b'; target[key] = 1;`), 'refused:key-write-compound-assignment')
  assert.equal(keySet(`target[String(1)] = 1;`), 'refused:key-origin-unsupported')
})

test('computed pattern keys retain a direct local call only for proved primitive completions', () => {
  const keys = (body: string) => {
    const { checker, flow, file } = programOf(
      resolve('test/fixtures/computed-key-set.ts'),
      PRELUDE + `function copy(){ ${body}; const { [key()]: result } = target; return result } copy()`,
      false
    )
    let key: ts.Expression | undefined
    const visit = (node: ts.Node): void => {
      if (ts.isComputedPropertyName(node)) key = node.expression
      ts.forEachChild(node, visit)
    }
    visit(file)
    assert.ok(key)
    return shown(computedKeySetVerdictOf(checker, flow, key, originAuthorityOf(checker, flow)))
  }
  assert.deepEqual(keys('function key():any{return undefined}'), ['undefined'])
  assert.deepEqual(keys('function key():any{return "text"}'), ['text'])
  assert.equal(keys('function key(undefined="other"):any{return undefined}'), 'refused:key-origin-unsupported')
  assert.equal(keys('function key():any{return undefined};key=()=>dynamicKey'), 'refused:key-origin-unsupported')
})

test('strict function-local var enumeration keys are written before their in-body use', () => {
  assert.deepEqual(keySet(`function copy() { "use strict"; for (var key in { a: 1 }) target[key] = 1 } copy();`), ['a'])
  assert.deepEqual(
    keySet(
      `function write(key) { target[key] = 1 } function copy() { "use strict"; var key = 'before'; for (key in { a: 1 }) write(key); key = 'after'; } copy();`
    ),
    ['a']
  )
  assert.equal(keySet(`function copy() { "use strict"; for (var key in { a: 1 }) {} target[key] = 1 } copy();`), 'refused:key-binding-var')
  assert.equal(
    keySet(`function copy() { "use strict"; for (var key in { a: 1 }) { key = 'b'; target[key] = 1 } } copy();`),
    'refused:key-binding-var'
  )
  assert.deepEqual(
    keySet(`function write(key) { target[key] = 1 } function copy() { "use strict"; var key;
      for (key in { a: 1 }) write(key);
      for (key in { b: 1 }) write(key);
    } copy();`),
    ['a', 'b']
  )
})

test('a public symbol alternative retains the restrictions on complete actual string keys', () => {
  assert.deepEqual(keySet(`const key = 'kept' as string | symbol; target[key] = 1;`), ['kept'])
  assert.deepEqual(keySet(`const key = 'kept' as 'kept' | symbol; target[key] = 1;`), ['kept'])
  assert.equal(keySet(`const key = 'kept' as symbol; target[key] = 1;`), 'refused:key-type-symbol')
  assert.equal(keySet(`const key = 'kept' as 'other' | symbol; target[key] = 1;`), 'refused:key-checker-flow-disagree')
  assert.equal(keySet(`const key = Symbol(); target[key] = 1;`), 'refused:key-origin-unsupported')
  assert.equal(
    keySet(`declare const flag: boolean; const key = flag ? 'kept' : Symbol(); target[key] = 1;`),
    'refused:key-origin-unsupported'
  )
})

test('for-in over a local literal: its static keys plus every named write through it', () => {
  assert.deepEqual(
    keySet(`const values: Record<string, number> = { a: 1, 'b': 2, 3: 3, ['e']: 5 }; values.c = 4; values['d'] = 5; ${FOR_IN}`),
    ['3', 'a', 'b', 'c', 'd', 'e']
  )
  // `null`/`undefined` hold no keys and refuse nothing.
  assert.deepEqual(keySet(`declare const flag: boolean; const values = flag ? { a: 1 } : null; ${FOR_IN}`), ['a'])
})

test('an options-bag setValues, reduced: subclass constructors forward literal options through this.setValues', () => {
  const source = `class Material {
      setValues( values ) {
        if ( values === undefined ) return;
        for ( const key in values ) {
          const newValue = values[ key ];
          if ( newValue === undefined ) continue;
          const currentValue = this[ key ];
          if ( currentValue === undefined ) continue;
          this[ key ] = newValue;
        }
      }
    }
    class Phong extends Material { constructor( parameters ) { super(); this.color = 0; this.setValues( parameters ); } }
    class Lambert extends Material { constructor( parameters ) { super(); this.setValues( parameters ); } }
    const color = 3;
    new Phong( { color, flatShading: true } );
    new Lambert( { color: 2, transparent: true, opacity: 0.5 } );`
  assert.deepEqual(keySet(source, { js: true, receiver: 'this' }), ['color', 'flatShading', 'opacity', 'transparent'])
  // One caller that passes an unknown object opens the whole set.
  assert.equal(keySet(`${source} new Phong( globalThis.options );`, { js: true, receiver: 'this' }), 'refused:object-origin-open-parameter')
  // A subclass override that stores under a computed key reaches the same literal.
  assert.equal(
    keySet(`${source} class Toon extends Phong { setValues( values ) { values[ globalThis.k ] = 1; } }`, { js: true, receiver: 'this' }),
    'refused:origin-computed-write'
  )
})

test('a target class, reduced: a local options literal grown by named writes and handed to texture.setValues', () => {
  const source = `class Texture { setValues( values ) { for ( const key in values ) this[ key ] = values[ key ]; } }
    class Target {
      constructor( options = {} ) { this.textures = [ new Texture() ]; this.apply( options ); }
      apply( options = {} ) {
        const values = { minFilter: 1, flipY: false };
        if ( options.wrapS !== undefined ) values.wrapS = options.wrapS;
        for ( let i = 0; i < this.textures.length; i ++ ) { const texture = this.textures[ i ]; texture.setValues( values ); }
      }
    }
    new Target( { wrapS: 2 } );`
  assert.deepEqual(keySet(source, { js: true, receiver: 'this' }), ['flipY', 'minFilter', 'wrapS'])
})

test('Object.keys iteration walks own keys only and needs no Object.prototype proof', () => {
  const ownOnly: Intrinsics = (intrinsic, member) => member !== undefined || intrinsic === 'Array'
  assert.deepEqual(keySet(`const o = { a: 1, b: 2 }; for (const key of Object.keys(o)) target[key] = 1;`, { intrinsics: ownOnly }), [
    'a',
    'b'
  ])
  assert.deepEqual(keySet(`const o = { a: 1 }; Object.keys(o).forEach((key) => { target[key] = 1 });`, { intrinsics: ownOnly }), ['a'])
  assert.equal(keySet(`const values = { a: 1 }; ${FOR_IN}`, { intrinsics: ownOnly }), 'refused:intrinsic-Object-prototype-unproven')
  assert.equal(
    keySet(`const o = { a: 1 }; for (const key of Object.keys(o)) target[key] = 1;`, { intrinsics: () => false }),
    'refused:intrinsic-Object.keys-unproven'
  )
})

test('direct literal key iteration cites every actual element and the Array iterator protocol', () => {
  assert.deepEqual(keySet(`for (const key of ['error', 'debug'] as string[]) target[key] = 1;`), ['debug', 'error'])
  assert.deepEqual(keySet(`for (const key of ['error', 2]) target[key] = 1;`), ['2', 'error'])
  assert.equal(
    keySet(`for (const key of ['error']) target[key] = 1;`, { intrinsics: () => false }),
    'refused:intrinsic-Array-prototype-unproven'
  )
  for (const iterable of [`['error', , 'debug']`, `['error', ...['debug']]`, `['error', dynamicKey]`]) {
    const answer = keySet(`const keys = ['error']; for (const key of ${iterable}) target[key] = 1;`)
    assert.equal(typeof answer, 'string', iterable)
    assert.match(answer as string, /^refused:/, iterable)
  }
  // A `const` array every mention of which only iterates or indexes it holds
  // exactly its literal's elements (`constArrayElementsOf`); one any mention
  // could hand onward or mutate does not.
  assert.deepEqual(keySet(`const keys = ['error', 'debug']; for (const key of keys) target[key] = 1;`), ['debug', 'error'])
  for (const escape of ['keys.push(dynamicKey);', 'keys[0] = dynamicKey;', 'const alias = keys;', 'external(keys);']) {
    const answer = keySet(`const keys = ['error']; ${escape} for (const key of keys) target[key] = 1;`)
    assert.equal(typeof answer, 'string', escape)
    assert.match(answer as string, /^refused:/, escape)
  }
  assert.equal(keySet(`for (let key of ['error']) { key = dynamicKey; target[key] = 1; }`), 'refused:key-binding-uninitialized')
})

test('without an intrinsic authority the Object.prototype obligation goes to the deferred ledger, or refuses', () => {
  assert.equal(keySet(`const values = { a: 1 }; ${FOR_IN}`, { intrinsics: null }), 'refused:intrinsic-Object-prototype-unproven')
  const { checker, flow, file } = programOf(
    resolve('test/fixtures/computed-key-set.ts'),
    `${PRELUDE}const values = { a: 1 }; ${FOR_IN}`,
    false
  )
  const ledger = createDeferredIntrinsicProtocolLedger()
  attachDeferredIntrinsicProtocolLedger(flow, ledger)
  const captured = ledger.capture(() => computedKeySetVerdictOf(checker, flow, keyOf(file, 'target'), originAuthorityOf(checker, flow)))
  assert.deepEqual(shown(captured.value), ['a'])
  assert.deepEqual(
    captured.requirements.map((requirement) => requirement.intrinsic),
    ['Object']
  )
})

test('property deletions preserve the upper bound on enumerated keys', () => {
  assert.deepEqual(keySet(`const values = { a: 1 }; delete values.a; ${FOR_IN}`), ['a'])
  assert.deepEqual(keySet(`const values = { a: 1 }; const alias = values; delete alias[dynamicKey]; ${FOR_IN}`), ['a'])
  assert.match(keySet(`const values = { a: 1 }; delete values[external(values)]; ${FOR_IN}`) as string, /^refused:/)
})

test('every way an origin can gain an unenumerated key refuses', () => {
  const cases: readonly (readonly [string, string])[] = [
    // mutation through the origin or an alias
    ['const values = { a: 1 }; values[dynamicKey] = 2;', 'origin-computed-write'],
    ['const values = { a: 1 }; const alias = values; alias[dynamicKey] = 2;', 'origin-computed-write'],
    ['const values = { a: 1 }; function mutate(v) { v[dynamicKey] = 1 } mutate(values);', 'origin-computed-write'],
    ['const values = { a: 1 }; Object.assign(values, globalThis);', 'origin-object-assign'],
    ['const values: any = { a: 1 }; values.__proto__ = globalThis;', 'origin-proto-write'],
    ['const values = { a: 1, m() {} }; values.m();', 'origin-method-call'],
    // escape to code or storage this proof cannot enumerate
    ['const values = { a: 1 }; external(values);', 'origin-to-unresolved-callee'],
    ['const values = { a: 1 }; JSON.stringify(values);', 'origin-to-unresolved-callee'],
    ['const values = { a: 1 }; (globalThis as any).stash = values;', 'origin-stored'],
    ['const values = { a: 1 }; const box = { inner: values };', 'origin-escapes'],
    ['const values = { a: 1 }; function give() { return values } give();', 'origin-escapes'],
    ['const values = { a: 1 }; function consume(v) { (arguments[0] as any).b = 1 } consume(values);', 'origin-arguments-object'],
    ['const values = { a: 1 }; let fn = (v: object) => {}; fn = external; fn(values);', 'origin-to-function-value'],
    ['export const values = { a: 1 };', 'origin-holder-exported'],
    // literal shapes whose key set is not static
    ['const values = { ...{ a: 1 } };', 'object-origin-open'],
    ['const values = { [dynamicKey]: 1 };', 'object-origin-open'],
    ['const values = { get a() { return 1 } };', 'literal-accessor'],
    ['const values = { __proto__: null, a: 1 };', 'literal-proto-key'],
    // origins outside the program
    ['declare const values: any;', 'object-origin-open'],
    ['const values = JSON.parse("{}");', 'object-origin-open']
  ]
  for (const [setup, reason] of cases) assert.equal(keySet(`${setup} ${FOR_IN}`), `refused:${reason}`, setup)
  assert.equal(keySet(`export function apply(values) { ${FOR_IN} } apply({ a: 1 });`), 'refused:object-origin-open-parameter')
  // A dispatched override receives the same argument.
  assert.equal(
    keySet(`class Base { take(v: object) {} } class Derived extends Base { take(v: any) { v[dynamicKey] = 1 } }
      declare const receiver: Base; const values = { a: 1 }; receiver.take(values); ${FOR_IN}`),
    'refused:origin-computed-write'
  )
})
