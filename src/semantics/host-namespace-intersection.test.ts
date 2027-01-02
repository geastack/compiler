import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { compile } from '../compiler.js'
import { noPluginCapabilities, type CompilerPlugin } from '../plugins/model.js'

const declaration = resolve('test/fixtures/host-namespace-intersection.d.ts')
const entry = resolve('test/fixtures/host-namespace-intersection.ts')
// A distinct root avoids merging this exact host declaration with lib.dom's
// navigator. The extra GPU capability matches the native host's intersection.
const declarationText = `
interface RecordingDevices { getUserMedia(options: { audio: boolean }): number }
interface RecordingHub { readonly mediaDevices: RecordingDevices }
declare const recordingHub: RecordingHub & { readonly gpu: { readonly enabled: boolean } }
`

const host: CompilerPlugin = {
  name: 'recordingHub-intersection-host',
  instantiate: () => ({
    producers: () => [],
    lower: () => false,
    capabilities: {
      ...noPluginCapabilities,
      hostNamespaces: {
        roots: new Set(['recordingHub']),
        typeofs: new Map([['recordingHub', 'object']]),
        methods: new Map([['recordingHub.mediaDevices.getUserMedia', { kind: 'path', text: 'test::captureAudio' }]]),
        properties: new Map(),
        propertySetters: new Map()
      },
      hostNamespaceRootDeclarations: [{ declarationName: 'recordingHub', declarationFileName: declaration }],
      hostNamespaceRootTypes: new Map([['recordingHub', 'test::RecordingHub']])
    }
  })
}

const build = (body: string) =>
  compile({
    rootFileNames: [entry, declaration],
    projectFileName: null,
    plugins: [host],
    sourceOverlay: new Map([
      [declaration, declarationText],
      [entry, `export {};\n${body}`]
    ])
  })

test('an intersected ambient root keeps its mediaDevices member on the host namespace path', () => {
  const result = build('const stream = recordingHub.mediaDevices.getUserMedia({ audio: true }); console.log(stream);')
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.ok(result.source, JSON.stringify([result.refusals, result.emissionRefusals, result.loweringBlockers]))
  assert.match(result.source, /test::captureAudio\(/)
  assert.doesNotMatch(JSON.stringify(result.diagnostics.diagnostics), /RecordingDevices@1/)
})

test('a shadowed local object does not borrow the ambient host path', () => {
  const result = build(`
    function capture(recordingHub: { mediaDevices: { getUserMedia(options: { audio: boolean }): number } }): number {
      return recordingHub.mediaDevices.getUserMedia({ audio: true });
    }
    console.log(capture({ mediaDevices: { getUserMedia: () => 7 } }));
  `)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.ok(result.source, JSON.stringify([result.refusals, result.emissionRefusals, result.loweringBlockers]))
  assert.doesNotMatch(result.source, /test::captureAudio\(/)
})

test('an intersected namespace segment cannot escape as a first-class host value', () => {
  const result = build('const media = recordingHub.mediaDevices; console.log(media.getUserMedia({ audio: true }));')
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.equal(result.source, null)
  const refusal = result.emissionRefusals.find((item) => item.key === 'host-invocation:recordingHub.mediaDevices:value')
  assert.ok(refusal, JSON.stringify(result.emissionRefusals))
  assert.match(refusal.reason, /host namespace used as a value/)
})
