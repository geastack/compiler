// A prop a component reads inside a closure its body runs on the spot -- an array method's callback, a helper's
// argument -- is a mount read like one in the body itself: the keyed arm builds the component again when its source
// changes, even though a slot shows the prop too. A closure a SLOT runs is the slot's: it re-runs with the slot, so
// the prop stays refreshed in place and the slot subscribes to it.
import assert from 'node:assert/strict'
import path from 'node:path'
import { compile } from '../dist/compiler.js'
const root = path.resolve(import.meta.dirname, '..')
const result = compile({
  rootFileNames: [path.join(root, 'test/runtime/jsx-conditional-component-arm-rebuilds-on-callback-read.tsx')],
  projectFileName: path.join(root, 'test/runtime/jsx-conditional-component-arm-rebuilds-on-callback-read.tsconfig.json')
})
assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
assert.deepEqual(result.loweringBlockers, [])
assert.deepEqual(result.emissionRefusals, [])
const cpp = result.source

const arms = [...cpp.matchAll(/(gea_e->c\d+)->geaArmKey\) != \(1\)\)\) goto (block\d+);\n\{\n/g)]
assert.equal(arms.length, 2, 'Both conditional arms must be keyed')
const builtBy = (check) => {
  const after = cpp.slice(check.index + check[0].length)
  return after.slice(0, after.indexOf(`goto ${check[2]};\n}`))
}
const [list, count] = arms.map(builtBy)

// LegList reads `mode` in a filter callback and `limit` in a helper's callback, both run while it is built.
assert(!list.includes('propsRefreshApply'), 'A prop read in a callback the body runs must not be refreshed in place')
for (const field of ['legs__rev', 'mode', 'limit']) {
  assert(
    new RegExp(`gea::jsx::subscribeSignal\\(\\w+, \\w+, &\\w+::${field}, gea_apply\\);`).test(
      list.slice(list.indexOf('gea_arm->geaArmKey = -1;'))
    ),
    `A change to the source of \`${field}\` must reset the arm`
  )
}

// LegCount reads `mode` in a filter callback inside a slot: refreshed in place, and that slot subscribes to it.
assert(!count.includes('gea_arm->geaArmKey = -1;'), 'A prop read only in slots must not rebuild the component')
assert(/->mode = gea_thunk\.call\(\);/.test(count), '`mode` must be refreshed in place')
const countSlot = /gea::jsx::subscribeSignal\((v\d+), gea_arg_0, &(gea_record_type_\d+)::legs__rev, gea_apply\);\n/.exec(cpp)
assert(countSlot, "The count slot must subscribe to the props record's `legs`")
assert(
  cpp
    .slice(countSlot.index + countSlot[0].length)
    .startsWith(`  gea::jsx::subscribeSignal(${countSlot[1]}, gea_arg_0, &${countSlot[2]}::mode, gea_apply);`),
  "The count slot must subscribe to `mode`, which only its filter's callback reads"
)
console.log('conditional-component-arm-rebuilds-on-callback-read: ok')
