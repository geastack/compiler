import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { compile } from '../compiler.js'
import { geaPlugin } from './gea/plugin.js'
import { noPluginCapabilities, type CompilerPlugin } from './model.js'

test('Gea declares explicit presence for its native DOM feature probes', () => {
  const { hostPropertyPresence } = geaPlugin.instantiate(new Map()).capabilities
  const window = hostPropertyPresence?.get('gea::host::WindowFacade')
  const document = hostPropertyPresence?.get('gea::host::DocumentFacade')
  assert.equal(window?.get('AnimationEvent'), false)
  assert.equal(window?.get('CompositionEvent'), false)
  assert.equal(window?.get('TextEvent'), false)
  assert.equal(window?.get('TransitionEvent'), false)
  assert.equal(window?.get('navigation'), false)
  assert.equal(window?.has('unlistedFeature'), false)
  assert.equal(document?.get('body'), true)
  assert.equal(document?.get('startViewTransition'), false)
})

test('an installed host constant survives another feature declaring that global absent', () => {
  const entry = resolve('test/fixtures/global-this-host-builtin.ts')
  const feature: CompilerPlugin = {
    name: 'absence-feature',
    instantiate: () => ({
      producers: () => [],
      lower: () => false,
      capabilities: { ...noPluginCapabilities, absentGlobals: new Set(['hostToken']) }
    })
  }
  const provider: CompilerPlugin = {
    name: 'constant-provider',
    instantiate: () => ({
      producers: () => [],
      lower: () => false,
      capabilities: { ...noPluginCapabilities, nativeConstants: new Map([['hostToken', '"supplied"']]) }
    })
  }
  for (const plugins of [
    [provider, feature],
    [feature, provider]
  ]) {
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      plugins,
      sourceOverlay: new Map([[entry, 'export {}; declare const hostToken: string; console.log(hostToken);']])
    })
    assert.equal(result.diagnostics.clean, true)
    assert.ok(result.source)
    assert.match(result.source, /"supplied"/)
    assert.doesNotMatch(result.source, /unreachableValue/)
  }
})

test('JavaScript emits a ReferenceError when an unbound name belongs to an absent host feature', () => {
  const entry = resolve('test/fixtures/unbound-host-reference.js')
  const absentFeature: CompilerPlugin = {
    name: 'absence-feature',
    instantiate: () => ({
      producers: () => [],
      lower: () => false,
      capabilities: { ...noPluginCapabilities, absentGlobals: new Set(['OptionalHostFixture']) }
    })
  }
  const run = (expression: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      plugins: [absentFeature],
      sourceOverlay: new Map([[entry, `export {}; try { ${expression}; } catch { console.log(1); }`]])
    })
  for (const expression of ['OptionalHostFixture', 'new OptionalHostFixture()', '({}) instanceof OptionalHostFixture']) {
    const result = run(expression)
    assert.equal(result.diagnostics.clean, true)
    assert.match(result.source ?? '', /throwReferenceError</)
  }
  const typo = run('OptionalHostTypo')
  assert.equal(typo.source, null)
  assert.match(typo.diagnostics.diagnostics[0]?.message ?? '', /Cannot find name 'OptionalHostTypo'/)
})

test('a plugin capability lets the frontend discard branches guarded by absent native members', () => {
  const entry = resolve('test/fixtures/global-this-host-builtin.ts')
  const declaration = resolve('test/fixtures/global-this-host-bindings.d.ts')
  const carrier = 'test::Window'
  const build = (declaresAbsence: boolean, singleton: boolean) => {
    const host: CompilerPlugin = {
      name: 'host-member-presence',
      instantiate: () => ({
        producers: () => [],
        lower: () => false,
        capabilities: {
          ...noPluginCapabilities,
          hostNamespaces: {
            roots: new Set(['hostWindow']),
            typeofs: new Map([['hostWindow', 'object']]),
            methods: new Map(),
            properties: new Map([['hostWindow.missing', 'gea::Undefined{}']]),
            propertySetters: new Map()
          },
          hostNamespaceRootDeclarations: [{ declarationName: 'hostWindow', declarationFileName: declaration }],
          hostNamespaceRootTypes: new Map([['hostWindow', carrier]]),
          ...(singleton && {
            hostNamespaces: noPluginCapabilities.hostNamespaces,
            hostNamespaceRootDeclarations: [],
            hostNamespaceRootTypes: new Map(),
            hostSingletonDeclarations: new Map([
              ['hostWindow', { declarationName: 'hostWindow', declarationFileName: declaration, nativePropertyCarrier: carrier }]
            ])
          }),
          hostPropertyPresence: declaresAbsence ? new Map([[carrier, new Map([['missing', false]])]]) : new Map()
        }
      })
    }
    return compile({
      rootFileNames: [entry, declaration],
      projectFileName: null,
      plugins: [host],
      sourceOverlay: new Map([
        [
          declaration,
          `interface HostWindow { readonly missing?: ${singleton ? 'number' : 'undefined'} }
          declare const hostWindow: HostWindow;`
        ],
        [
          entry,
          `export {};
          if (typeof hostWindow.missing === 'function') {
            const invalid: number = 'unreachable';
            console.log(invalid);
          }
          console.log(42);`
        ]
      ])
    })
  }
  for (const singleton of [false, true]) {
    const authenticated = build(true, singleton)
    assert.equal(authenticated.diagnostics.clean, true, JSON.stringify(authenticated.diagnostics.diagnostics))
    assert.ok(authenticated.source)
    assert.doesNotMatch(authenticated.source, /unreachable/)
    const declarationOnly = build(false, singleton)
    assert.ok(
      declarationOnly.diagnostics.diagnostics.some((diagnostic) =>
        /Type 'string' is not assignable to type 'number'/.test(diagnostic.message)
      )
    )
  }
})
