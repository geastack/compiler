// Replacing one row's array re-renders that row's inner list, not the whole list.
import assert from 'node:assert/strict'
import path from 'node:path'
import { compile } from '../dist/compiler.js'
const root = path.resolve(import.meta.dirname, '..')
const result = compile({
  rootFileNames: [path.join(root, 'test/runtime/jsx-row-array-revision.tsx')],
  projectFileName: path.join(root, 'test/runtime/jsx-row-array-revision.tsconfig.json')
})
assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
assert.deepEqual(result.loweringBlockers, [])
assert.deepEqual(result.emissionRefusals, [])
const cpp = result.source
const record = /struct (gea_record_type_\d+) final \{[^}]*gea::embedded::ui::Signal<void> words__rev;/.exec(cpp)
assert(record, 'A rendered array member of a row record must get its own revision cell')
assert(
  new RegExp(`subscribeSignal\\([^;]*&${record[1]}::words__rev, gea_apply\\)`).test(cpp),
  "The row's inner list must subscribe to the row's own revision"
)
const fill = /(\w+)->words = std::move\(\w+\);\n\1->words__rev\.notify\(\);\n([^\n]*)\n/.exec(cpp.slice(cpp.indexOf('"w0"')))
assert(fill, 'Replacing a row array must tick that row')
assert(!/rows__rev/.test(fill[2]), 'Replacing a row array must not tick the whole list')
assert(
  /push\((\w+)->rows, [^;]*\);\s*gea::runtime::array::notifyListChange\(\1->rows__rev, \1->rows, gea::runtime::array::ListChangeKind::Push\);/.test(
    cpp
  ),
  'Adding a row still ticks the list'
)
console.log('row-array-revision: ok')
