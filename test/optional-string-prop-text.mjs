// A text child over an optional string prop (`{props.label}`, `label?: string`)
// re-renders when the caller passes a new label, in every position: the
// component's own body and a conditional arm.
import assert from 'node:assert/strict'
import path from 'node:path'
import { compile } from '../dist/compiler.js'
const root = path.resolve(import.meta.dirname, '..')
const result = compile({
  rootFileNames: [path.join(root, 'test/runtime/jsx-optional-string-prop-text.tsx')],
  projectFileName: path.join(root, 'test/runtime/jsx-optional-string-prop-text.tsconfig.json')
})
assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
assert.deepEqual(result.loweringBlockers, [])
assert.deepEqual(result.emissionRefusals, [])
const lines = result.source.split('\n')
for (const cls of ['dial-frame', 'dial-label', 'dial-outer-label']) {
  const at = lines.findIndex((line) => line.includes(`("class"), ("${cls}")`))
  assert.ok(at >= 0, `${cls} must be emitted`)
  const node = /prop\((v\d+),/.exec(lines[at])[1]
  const near = lines.slice(at, at + 8).join('\n')
  assert.match(near, new RegExp(`reactiveChildApply\\(${node},`), `${cls}: the label text must be a re-runnable slot`)
  assert.match(near, new RegExp(`subscribeSignal\\(${node}, [^;]*::label__rev, gea_apply\\)`), `${cls}: the slot must follow label__rev`)
  assert.doesNotMatch(near, new RegExp(`gea::jsx::child\\(${node}, v\\d+\\);`), `${cls}: the label must not be appended once`)
}
console.log('optional-string-prop-text: ok')
