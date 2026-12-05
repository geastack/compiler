// A conditional arm that is a component reading a prop OUTSIDE its slots -- a branch in its body -- is built again
// when that prop's source changes: the props record is not refreshed in place, and the arm resets its key so its next
// run builds the component from the new value.
import assert from 'node:assert/strict'
import path from 'node:path'
import { compile } from '../dist/compiler.js'
const root = path.resolve(import.meta.dirname, '..')
const result = compile({
  rootFileNames: [path.join(root, 'test/runtime/jsx-conditional-component-arm-rebuilds-on-mount-read.tsx')],
  projectFileName: path.join(root, 'test/runtime/jsx-conditional-component-arm-rebuilds-on-mount-read.tsconfig.json')
})
assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
assert.deepEqual(result.loweringBlockers, [])
assert.deepEqual(result.emissionRefusals, [])
const cpp = result.source
const check = /(gea_e->c\d+)->geaArmKey\) != \(1\)\)\) goto (block\d+);\n\{\n/.exec(cpp)
assert(check, 'The conditional arm must be keyed: built only under `geaArmKey != 1`')
const after = cpp.slice(check.index + check[0].length)
const built = after.slice(0, after.indexOf(`goto ${check[2]};\n}`))
assert(!built.includes('propsRefreshApply'), 'A prop the component branches on must not be refreshed in place')
assert(
  new RegExp(
    `\\[gea_arm = ${check[1].replace(/[>-]/g, '\\$&')}\\]\\(\\) mutable \\{ gea_arm->geaArmKey = -1; \\};\\n\\s*gea::jsx::subscribeSignal\\(\\w+, \\w+, &\\w+::transit__rev, gea_apply\\);`
  ).test(built),
  "A new store object must reset the arm's key so the component is built again"
)
console.log('conditional-component-arm-rebuilds-on-mount-read: ok')
