import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../../../compiler.js'
import { noPluginCapabilities, type CompilerPlugin } from '../../../plugins/model.js'
import type { HostMemberTable } from './host-members.js'

const declarations = resolve('test/fixtures/structural-host-input.d.ts')
const entry = resolve('test/fixtures/structural-host-input.ts')
const members: HostMemberTable = new Map([
  ['TestControl.listen', { kind: 'method', emit: '({receiver}).listen({arg0})', arity: 1 }],
  [
    'TestControl.checked',
    {
      kind: 'property',
      emit: '({receiver}).state->checked',
      store: '({receiver}).state->checked = {value}',
      unionResultRepresentation: { kind: 'scalar', domain: 'boolean' }
    }
  ],
  [
    'TestControl.disabled',
    {
      kind: 'property',
      emit: '({receiver}).state->disabled',
      store: '({receiver}).state->disabled = {value}',
      unionResultRepresentation: { kind: 'scalar', domain: 'boolean' }
    }
  ],
  [
    'TestControl.value',
    {
      kind: 'property',
      emit: '({receiver}).state->value',
      store: '({receiver}).state->value = {value}',
      unionResultRepresentation: { kind: 'string' }
    }
  ],
  ['TestControl.onchange', { kind: 'property', emit: null, store: '({receiver}).listen({value})' }],
  ['TestControl.oninput', { kind: 'property', emit: null, store: '({receiver}).listen({value})' }]
])
const plugin: CompilerPlugin = {
  name: 'structural-host-input',
  instantiate: () => ({
    producers: () => [],
    lower: () => false,
    capabilities: {
      ...noPluginCapabilities,
      nativeTypesByDeclaration: new Map([
        ['Control', { declarationName: 'Control', declarationFileName: declarations, native: 'TestControl' }]
      ]),
      hostNamespaceRootDeclarations: [{ declarationName: 'controls', declarationFileName: declarations }],
      hostNamespaces: {
        roots: new Set(['controls']),
        typeofs: new Map(),
        methods: new Map(),
        properties: new Map([
          ['controls.toggle', 'toggle'],
          ['controls.distance', 'distance'],
          ['controls.strength', 'strength']
        ]),
        propertySetters: new Map()
      },
      hostMembers: members
    }
  })
}

test('a structural const with a host or literal fallback retains its handle for reads, writes and chained listeners', () => {
  const result = compile({
    rootFileNames: [entry, declarations],
    projectFileName: null,
    plugins: [plugin],
    sourceOverlay: new Map([
      [
        declarations,
        `interface Control {
        listen(handler: () => void): void
        checked: boolean; value: string; disabled: boolean
        onchange: (() => void) | null; oninput: (() => void) | null
      }
      declare const controls: { toggle: Control; distance: Control; strength: Control }`
      ],
      [
        entry,
        `type Toggle = Pick<Control, 'checked'> & Partial<Pick<Control, 'onchange'>>
      type Slider = Pick<Control, 'value'> & Partial<Pick<Control, 'oninput' | 'disabled'>>
      function install(live: boolean) {
        const auto: Toggle = (live ? controls.toggle : null) ?? {checked: true}
        const distance: Slider = (live ? controls.distance : null) ?? {value: '2'}
        const strength: Slider = (live ? controls.strength : null) ?? {value: '28'}
        auto.checked = false
        distance.value = '4'
        function display() {
          distance.disabled = !auto.checked
          console.log(auto.checked, distance.value, strength.value)
        }
        auto.onchange = distance.oninput = strength.oninput = display
        display()
      }
      install(true)
      install(false)`
      ]
    ])
  })
  assert.ok(
    result.source,
    JSON.stringify([result.diagnostics.diagnostics, result.refusals, result.emissionRefusals, result.loweringBlockers])
  )
  const dir = mkdtempSync(join(tmpdir(), 'structural-host-input-'))
  try {
    writeFileSync(join(dir, 'structural-host-input.hpp'), result.source)
    const binary = join(dir, process.platform === 'win32' ? 'input.exe' : 'input')
    const build = spawnSync(
      process.env.CXX ?? 'clang++',
      ['-std=c++20', '-I', dir, '-I', resolve('src/targets/cpp/runtime'), resolve('test/fixtures/structural-host-input.cpp'), '-o', binary],
      { encoding: 'utf8' }
    )
    assert.equal(build.status, 0, build.error?.message ?? build.stderr)
    const run = spawnSync(binary, [], { encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr)
    assert.deepEqual(run.stdout.trim().replaceAll('\r\n', '\n').split('\n'), [
      'false 4 5',
      'false 4 28',
      'true 4 5',
      'true 6 5',
      'true 6 7'
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
