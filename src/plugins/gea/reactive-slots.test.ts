import assert from 'node:assert/strict'
import test from 'node:test'
import ts from '#typescript'
import { geaReactiveSlotTransform } from './reactive-slots.js'

const rewrite = (text: string): string => {
  const out = geaReactiveSlotTransform({ fileName: 'app.tsx', text })
  assert.ok(out, 'the transform claimed nothing')
  return out
}

/** The rewritten file still parses as TSX: an insertion or a thunk spliced in the wrong place would not. */
const assertParses = (text: string): void => {
  const file = ts.createSourceFile('app.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const diagnostics = (file as unknown as { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics
  assert.equal(
    diagnostics.length,
    0,
    `${text}\n${diagnostics.map((item) => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n')}`
  )
}

const store = `declare const store: { notes: string[]; loading: boolean; open: boolean; count: number; selected: string }
declare function List(): JSX.Element
declare function Detail(props: { note: string }): JSX.Element
`

// The Casey dashboard's note list: its condition read the whole library, so every note that changed rebuilt
// the list -- and scrolled it back to the top. The thunk now keeps the arm it built while the arm is the same.
test('a ternary child with JSX arms keeps the arm it mounted', () => {
  const out = rewrite(`${store}
function Body() {
  return <div>{!store.loading && store.notes.length === 0 ? <span>empty</span> : <List />}</div>
}
`)
  assertParses(out)
  assert.ok(out.includes('const __geaArm0: { key: number; node: JSX.Element | null } = { key: -1, node: null }; return <div>'), out)
  assert.ok(out.includes('const __arm = (!store.loading && store.notes.length === 0) ? 1 : 0;'), out)
  assert.ok(
    out.includes(
      'if (__geaArm0.key !== __arm) { __geaArm0.key = __arm; __geaArm0.node = __arm === 1 ? (<span>empty</span>) : (<List />); }'
    ),
    out
  )
  // Both arms are nodes, so the slot stays a node rather than becoming an optional one.
  assert.ok(out.includes('return __geaArm0.node!; })()'), out)
})

test('a null arm and a plainly boolean && keep their arm too, and the slot may be empty', () => {
  const out = rewrite(`${store}
function Body() {
  const title = 'x'
  return (
    <div>
      {store.open ? <List /> : null}
      {store.count > 0 && <b>{title}</b>}
    </div>
  )
}
`)
  assertParses(out)
  assert.ok(out.includes('__geaArm0.node = __arm === 1 ? (<List />) : null;'), out)
  assert.ok(out.includes('const __arm = (store.count > 0) ? 1 : 0;'), out)
  assert.ok(out.includes('__geaArm1.node = __arm === 1 ? (<b>{title}</b>) : null;'), out)
  assert.ok(out.includes('return __geaArm1.node; })()'), out)
  // Both caches are declared before the statement the JSX is in, after the locals it reads.
  assert.ok(out.indexOf("const title = 'x'") < out.indexOf('const __geaArm0'), out)
})

test('slots inside a kept arm are still claimed on their own', () => {
  const out = rewrite(`${store}
function Body() {
  return <div>{store.open ? <p class={store.loading ? 'dim' : 'on'}>{store.selected.toUpperCase()}</p> : null}</div>
}
`)
  assertParses(out)
  assert.ok(out.includes(`class={(() => (store.loading ? 'dim' : 'on'))()}`), out)
  assert.ok(out.includes('{(() => (store.selected.toUpperCase()))()}'), out)
  assert.ok(out.includes('__geaArm0.node = __arm === 1 ?'), out)
})

// What must still rebuild when the arm stays: a component whose props read state only sees the new value
// when its call runs again.
test('an arm that is a component reading state in its props keeps the whole-expression thunk', () => {
  const out = rewrite(`${store}
function Body() {
  return <div>{store.open ? <Detail note={store.selected} /> : null}</div>
}
`)
  assert.ok(!out.includes('__geaArm'), out)
  assert.ok(out.includes('{(() => (store.open ? <Detail note='), out)
})

test('a conditional in a concise arrow, an && over a number and a JSX condition are left whole', () => {
  const out = rewrite(`${store}
const rows = <div>{store.notes.map((note) => <p>{note.length > 3 ? <b>long</b> : null}</p>)}</div>
function Body() {
  return <div>{store.count && <b>n</b>}</div>
}
`)
  assert.ok(!out.includes('__geaArm'), out)
})
