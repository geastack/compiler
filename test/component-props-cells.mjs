// A reactive component prop updates the nodes that read it, never the whole component.
import assert from 'node:assert/strict'
import path from 'node:path'
import { compile } from '../dist/compiler.js'
const root = path.resolve(import.meta.dirname, '..')
const result = compile({
  rootFileNames: [path.join(root, 'test/runtime/jsx-component-props-cells.tsx')],
  projectFileName: path.join(root, 'test/runtime/jsx-component-props-cells.tsconfig.json')
})
assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
assert.deepEqual(result.loweringBlockers, [])
assert.deepEqual(result.emissionRefusals, [])
const cpp = result.source
assert.match(cpp, /reactiveStyleApply\([^;]*"--displayMode"/, 'A reactive CSS variable must retain its literal spelling')
assert.match(cpp, /styleProperty\([^;]*"left"/, 'The same literal must keep its declared properties')
const record = /struct (gea_record_type_\d+) final \{[^}]*gea::embedded::ui::Signal<bool> picked;/.exec(cpp)
assert(record, 'A prop the component binds and its caller computes reactively must be held in a cell')
assert(
  new RegExp(`subscribeSignal\\(\\w+, gea_arg_0, &${record[1]}::picked, gea_apply\\)`).test(cpp),
  "The component's slots must bind the prop's cell"
)
const choice = /&(gea_class_decl_\w+)::picked, gea_apply\)/.exec(cpp.replace(new RegExp(`&${record[1]}::picked`, 'g'), ''))
assert(choice, 'Something must subscribe to the store the prop is computed from')
const refresh = new RegExp(
  `const auto gea_apply = gea::jsx::detail::propsRefreshApply\\(\\w+, \\[(gea_props_\\w+), gea_thunk = [^\\]]+\\]\\(\\) mutable \\{ \\1->picked = gea_thunk\\.call\\(\\); \\}\\);\\n\\s*gea::jsx::subscribeSignal\\([^;]*&${choice[1]}::picked, gea_apply\\);`
)
assert(refresh.test(cpp), 'The caller must write the re-evaluated prop into the cell when the store changes')
assert(
  !new RegExp(
    `reactiveNodeApply\\([^;]*\\);\\n(\\s*gea::jsx::subscribeSignal\\([^;]*\\);\\n)*\\s*gea::jsx::subscribeSignal\\([^;]*&${choice[1]}::picked`
  ).test(cpp),
  'A prop change must not rebuild the component subtree'
)
console.log('component-props-cells: ok')
