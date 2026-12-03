// An interface family (`Slot extends Row`) is laid out as ONE struct, so the
// members only `Slot` declares are presence-bit optionals there. A JSX row
// that binds them must still update when they are written in place: each
// gets a revision companion that every write ticks and the binding subscribes
// to. Before, they were plain members, read once when the row was built, and
// a recycled list showed its first rows and then nothing.
import assert from 'node:assert/strict'
import path from 'node:path'
import { compile } from '../dist/compiler.js'

const root = path.resolve(import.meta.dirname, '..')
const fixture = path.join(root, 'test/runtime/jsx-extended-interface-reactive-fields.tsx')
const result = compile({
  rootFileNames: [fixture],
  projectFileName: path.join(root, 'test/runtime/jsx-extended-interface-reactive-fields.tsconfig.json')
})
assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
assert.deepEqual(result.loweringBlockers, [])
assert.deepEqual(result.emissionRefusals, [])
const cpp = result.source

const struct = /struct (gea_record_type_\d+) final \{[^}]*\btitle;[^}]*\btop;/.exec(cpp)
assert(struct, 'Row and Slot share one family struct holding title and top')
const name = struct[1]
const body = cpp.slice(struct.index, cpp.indexOf('\n};', struct.index))
for (const key of ['slot', 'top', 'shown']) {
  assert.match(body, new RegExp(`Signal<void> ${key}__rev;`), `${key}: the family-only member needs a revision companion`)
  assert.match(cpp, new RegExp(`subscribeSignal\\([^;]*&${name}::${key}__rev,`), `${key}: the row binding must subscribe to it`)
}
// Writes through a parameter of a class that does not own the array, the way a
// recycling controller re-fills a slot, tick the companion beside the store.
for (const key of ['top', 'shown']) {
  const writes = [...cpp.matchAll(new RegExp(`gea_arg_0->${key} = [^\\n]*\\n([^\\n]*)`, 'g'))]
  assert(writes.length > 0, `${key}: the in-place write through a parameter is emitted`)
  for (const write of writes) assert.match(write[1], new RegExp(`gea_arg_0->${key}__rev\\.notify\\(\\);`), `${key}: the write notifies`)
}
console.log('PASS: members an extended interface adds to its family struct stay reactive under in-place writes')
