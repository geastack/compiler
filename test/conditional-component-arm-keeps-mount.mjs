// A conditional arm that is a component reading a store object in its props stays mounted when that object is
// replaced: the new value is written into the props record in place, and the arm is built only when it changes.
import assert from 'node:assert/strict'
import path from 'node:path'
import { compile } from '../dist/compiler.js'
const root = path.resolve(import.meta.dirname, '..')
const result = compile({
  rootFileNames: [path.join(root, 'test/runtime/jsx-conditional-component-arm-keeps-mount.tsx')],
  projectFileName: path.join(root, 'test/runtime/jsx-conditional-component-arm-keeps-mount.tsconfig.json')
})
assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
assert.deepEqual(result.loweringBlockers, [])
assert.deepEqual(result.emissionRefusals, [])
const cpp = result.source
const props = /struct (gea_record_type_\d+) final \{[^}]*gea::Ref<gea_record_type_\d+> row;[^}]*Signal<void> row__rev;/.exec(cpp)
assert(props, 'The record prop must have a revision cell the component subscribes to')
assert(
  new RegExp(`subscribeSignal\\(\\w+, gea_arg_0, &${props[1]}::row__rev, gea_apply\\)`).test(cpp),
  "The component's slots must bind the prop"
)
// The arm's thunk builds the component only when its key changes, and hands back the node it kept otherwise.
const check = /->geaArmKey\) != \(1\)\)\) goto (block\d+);\n\{\n/.exec(cpp)
assert(check, 'The conditional arm must be keyed: built only under `geaArmKey != 1`')
const after = cpp.slice(check.index + check[0].length)
const built = after.slice(0, after.indexOf(`goto ${check[1]};\n}`))
assert(after.slice(after.indexOf(`${check[1]}:`)).includes('return gea_e->c0->geaArmNode;'), 'Otherwise the kept node is handed back')
assert(new RegExp(`makeRef<${props[1]}>\\(\\)`).test(built), 'The props record must be built only inside the key check')
assert(
  /propsRefreshApply\(\w+, \[(gea_props_\w+), gea_thunk = [^\]]+\]\(\) mutable \{ \1->row = gea_thunk\.call\(\); \1->row__rev\.notify\(\); \}\);\n\s*gea::jsx::subscribeSignal\([^;]*::transit__rev, gea_apply\);/.test(
    built
  ),
  'A new store object must be written into the mounted props record in place, behind the rebuilds'
)
assert.equal(cpp.split(`makeRef<${props[1]}>()`).length - 1, 1, 'Nothing else may build the props record again')
console.log('conditional-component-arm-keeps-mount: ok')
