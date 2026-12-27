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
  assert.ok(
    out.includes(
      'const __geaArm0: { geaArmKey: number; geaArmNode: JSX.Element | null } = { geaArmKey: -1, geaArmNode: null }; return <div>'
    ),
    out
  )
  assert.ok(
    out.includes(
      'if (!store.loading && store.notes.length === 0) { if (__geaArm0.geaArmKey !== 1) { __geaArm0.geaArmKey = 1; __geaArm0.geaArmNode = (<span>empty</span>); } } ' +
        'else if (__geaArm0.geaArmKey !== 0) { __geaArm0.geaArmKey = 0; __geaArm0.geaArmNode = (<List />); }'
    ),
    out
  )
  // Both arms are nodes, so the slot stays a node rather than becoming an optional one.
  assert.ok(out.includes('return __geaArm0.geaArmNode!; })()'), out)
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
  assert.ok(
    out.includes('if (store.open) { if (__geaArm0.geaArmKey !== 1) { __geaArm0.geaArmKey = 1; __geaArm0.geaArmNode = (<List />); } }'),
    out
  )
  assert.ok(out.includes('else if (__geaArm0.geaArmKey !== 0) { __geaArm0.geaArmKey = 0; __geaArm0.geaArmNode = null; }'), out)
  assert.ok(
    out.includes(
      'if (store.count > 0) { if (__geaArm1.geaArmKey !== 1) { __geaArm1.geaArmKey = 1; __geaArm1.geaArmNode = (<b>{title}</b>); } }'
    ),
    out
  )
  assert.ok(out.includes('return __geaArm1.geaArmNode; })()'), out)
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
  assert.ok(
    out.includes('if (store.open) { if (__geaArm0.geaArmKey !== 1) { __geaArm0.geaArmKey = 1; __geaArm0.geaArmNode = (<p class='),
    out
  )
})

// The CoreP4X launcher: `{shell.app >= 0 ? <div>{shell.app === FRACTAL ? <Fractal/> : null}</div> : null}`. Both
// caches live in the frame that builds the tree, so the inner one outlived the outer arm: closing the app tore the
// div down, and reopening built a new div whose inner thunk still held key 1 and returned the dead node -- an empty
// div on every reopen. Building an arm now forgets what the conditionals inside it built.
test('building an arm resets the caches of the conditionals nested in it', () => {
  const out = rewrite(`${store}
function Body() {
  return <div>{store.count >= 0 ? <p>{store.count === 1 ? <List /> : null}</p> : null}</div>
}
`)
  assertParses(out)
  assert.ok(
    out.includes(
      'if (store.count >= 0) { if (__geaArm0.geaArmKey !== 1) { __geaArm0.geaArmKey = 1; __geaArm1.geaArmKey = -1; __geaArm0.geaArmNode = (<p>'
    ),
    out
  )
  // The inner arm resets nothing: it has no conditional inside it.
  assert.ok(
    out.includes(
      'if (store.count === 1) { if (__geaArm1.geaArmKey !== 1) { __geaArm1.geaArmKey = 1; __geaArm1.geaArmNode = (<List />); } }'
    ),
    out
  )
})
// A component arm stays mounted too: its state-reading prop is a thunk of its own, which the invocation writes into
// the props cell in place.
test('an arm that is a component reading state in its props keeps its arm, and the prop is its own thunk', () => {
  const out = rewrite(`${store}
function Body() {
  return <div>{store.open ? <Detail note={store.selected} /> : null}</div>
}
`)
  assertParses(out)
  assert.ok(
    out.includes(
      'if (store.open) { if (__geaArm0.geaArmKey !== 1) { __geaArm0.geaArmKey = 1; __geaArm0.geaArmNode = (<Detail note={(() => (store.selected))()} />); } }'
    ),
    out
  )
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

/** Semantic diagnostics of the rewritten file, typechecked strictly against a minimal JSX namespace. */
const semanticErrorsOf = (text: string): string[] => {
  const jsx =
    'declare namespace JSX { interface Element { readonly __jsx: true } interface IntrinsicElements { [name: string]: unknown } }\n'
  const source = ts.createSourceFile('app.tsx', jsx + text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const options: ts.CompilerOptions = { strict: true, noEmit: true, noLib: true, jsx: ts.JsxEmit.Preserve, types: [] }
  const host = ts.createCompilerHost(options)
  host.getSourceFile = (name) => (name === 'app.tsx' ? source : undefined)
  host.fileExists = (name) => name === 'app.tsx'
  const program = ts.createProgram(['app.tsx'], options, host)
  return program.getSemanticDiagnostics(source).map((item) => ts.flattenDiagnosticMessageText(item.messageText, '\n'))
}

// Settings' app page: `target !== null ? <b>{target.label}</b> : null` stopped compiling ("'target' is possibly
// 'null'") when the arm was built under a 0/1 flag computed from the test, which narrows nothing.
test('an arm is built under its own condition, so a null test still narrows inside it', () => {
  const source = `declare function moveTarget(): { label: string } | null
declare const store: { count: number }
function Page() {
  const target = moveTarget()
  return <div>{target !== null ? <b>{\`Move to \${target.label}\`}</b> : null}{store.count > 0 && <i>{target?.label}</i>}</div>
}
`
  assert.deepEqual(semanticErrorsOf(source), [], 'the source itself must typecheck')
  const out = rewrite(source)
  assert.ok(out.includes('__geaArm0'), out)
  assert.deepEqual(semanticErrorsOf(out), [], out)
})

test('forwarded props and render arguments stay live without rebinding a callback', () => {
  const out = rewrite(`
function List({ offset: y, draw }: Props) {
  return <Row offset={y} draw={draw} />
}
function Row({ offset, draw }: Props) {
  return <div style={{ top: offset }}>{draw(offset)}</div>
}`)
  assertParses(out)
  assert.match(out, /__geaProps\.offset/)
  assert.match(out, /draw\(__geaProps\.offset\)/)
  assert.doesNotMatch(out, /__geaProps\.draw\(/)
})

test('a shadowed parameter remains local and mutable or defaulted props are left intact', () => {
  const out = rewrite(`function Row({ index }: Props) {
    return <div onClick={(index) => log(index)}>{index}</div>
  }`)
  assertParses(out)
  assert.ok(out.includes('(index) => log(index)'))
  assert.ok(out.includes('__geaProps.index'))
  for (const text of [
    'function Row({ index = 1 }: Props) { return <div>{index}</div> }',
    'function Row({ index }: Props) { return <div>{index++}</div> }',
    'function Row({ index }: Props) { const __geaProps = 1; return <div>{index}</div> }'
  ]) {
    assert.equal(geaReactiveSlotTransform({ fileName: 'row.tsx', text }), null)
  }
})

test('a direct virtual list map supplies a lazy row factory with the original array index', () => {
  const out = rewrite(`function List() {
    return <virtual-list itemHeight={36} slotCount={8}>{items.map((item, index) => <Row value={item} index={index} />)}</virtual-list>
  }`)
  assertParses(out)
  assert.ok(out.includes('data-gea-virtual-row='))
  assert.ok(out.includes('const index = __geaRowIndex'))
  assert.ok(out.includes('itemHeight={36} slotCount={8}'))
  assert.ok(!out.includes('.map('))
})

test('computed virtual list data is evaluated once and ordinary maps stay eager', () => {
  const out = rewrite(`function List() {
    return <div><virtual-list>{readItems().map(item => <Row value={item} />)}</virtual-list>
      <span>{other.map(item => <Row value={item} />)}</span></div>
  }`)
  assertParses(out)
  assert.equal(out.split('readItems()').length, 2)
  assert.ok(out.includes('other.map('))
})

test('an app-managed list retains its existing children', () => {
  const text = '<virtual-list content-height={height}>{slots.map(slot => <Row value={slot} />)}</virtual-list>'
  const out = geaReactiveSlotTransform({ fileName: 'app.tsx', text }) ?? text
  assert.ok(out.includes('slots.map('))
  assert.ok(!out.includes('data-gea-virtual-row'))
})
