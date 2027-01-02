import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../dist/compiler.js'

const entry = resolve('test/runtime/structural-live-record-copy.ts')
const plain = readFileSync(entry, 'utf8')
// resize() has filled all three fields before the narrower consumer runs.
// The wider slot can also have optional fields, as in a partial display report.
const optional = plain
  .replace('width: number; height: number; aa: string;', 'width?: number; height?: number; aa?: string;')
  .replace('report({ graphics })', 'report({ graphics: graphics as { actual: Summary | undefined } })')

for (const [label, source] of [
  ['required', plain],
  ['optional', optional]
] as const) {
  test('copying ' + label + ' fields from a live structural view reads the origin', () => {
    // Closing script scope widens the field to a union, bypassing this conversion.
    const result = compile({
      rootFileNames: [entry],
      projectFileName: resolve('test/runtime/tsconfig.json'),
      closedScriptScope: false,
      sourceOverlay: new Map([[entry, source]])
    })
    assert.equal(result.diagnostics.diagnostics.length, 0, result.diagnostics.diagnostics.map((d) => d.message).join('\n'))
    assert.ok(result.certificate, result.refusals.map((r) => r.reason).join('\n'))
    assert.ok(result.source, result.emissionRefusals.map((r) => r.reason).join('\n'))

    // The source of this owned projection is itself a live view. Its own
    // slots are placeholders. Direct reads are valid only on a plain branch.
    const copy = result.source
      .split('\n')
      .find((line) => /gea_record_type_\d+ gea_view_\w+\(const gea::Ref<gea_record_type_\d+>& gea_view_source\) \{/.test(line))
    assert.ok(copy, 'expected a live-to-owned record projection')
    const from = /const gea::Ref<(gea_record_type_\d+)>/.exec(copy)
    assert.ok(from)
    assert.ok(result.source.includes('makeLiveViewWithOrigin<' + from[1] + '>'))
    assert.match(copy, /readLiveField|hasLiveFieldView|readFieldView/)
  })
}
