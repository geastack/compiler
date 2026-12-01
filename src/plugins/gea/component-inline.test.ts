import assert from 'node:assert/strict'
import test from 'node:test'
import { geaComponentInlineTransform } from './component-inline.js'

const inline = (text: string): string | null => geaComponentInlineTransform({ fileName: 'app.tsx', text })

const store = `declare const player: { position: number; playing: boolean }
declare function playLabel(position: number): string
declare function toggle(): void
`

// The invocation the Casey dashboard re-built ten times a second: a `props`
// parameter, a handler reading a callback prop, and a label computed by a call.
// Every element must survive a change, so the call site must become the element.
test('a whole-props component with a handler and a computed label is inlined', () => {
  const out = inline(`${store}
function BracketButton(props: { label: string; onPick: () => void }) {
  return <div class="b" onClick={() => props.onPick()}><span>{props.label}</span></div>
}
const tree = <div><BracketButton label={playLabel(player.position)} onPick={() => toggle()} /></div>
`)
  assert.ok(out)
  assert.ok(!out.includes('<BracketButton'), out)
  assert.ok(out.includes('onClick={() => (() => toggle())()}'), out)
  assert.ok(out.includes('<span>{(playLabel(player.position))}</span>'), out)
})

test('a destructured component keeps working and reads a callback as a whole attribute value', () => {
  const out = inline(`${store}
const Item = ({ on, onPick }: { on: boolean; onPick: () => void }) => <span class={on ? 'on' : 'off'} onClick={onPick} />
const tree = <div><Item on={player.playing} onPick={() => toggle()} /></div>
`)
  assert.ok(out)
  assert.ok(out.includes(`<span class={(player.playing) ? 'on' : 'off'} onClick={(() => toggle())} />`), out)
})

// A call evaluated once per change is the same program; evaluated twice, or at
// click time instead of render time, it is not.
test('a computed prop read twice, or inside a handler, keeps the invocation', () => {
  const twice = inline(`${store}
function Twice(props: { label: string }) {
  return <div title={props.label}>{props.label}</div>
}
const tree = <div><Twice label={playLabel(player.position)} /></div>
`)
  assert.equal(twice, null)
  const late = inline(`${store}
declare function log(text: string): void
function Late(props: { label: string }) {
  return <div onClick={() => log(props.label)} />
}
const tree = <div><Late label={playLabel(player.position)} /></div>
`)
  assert.equal(late, null)
})

test('a callback with an unannotated parameter, or one the body captures, keeps the invocation', () => {
  const untyped = inline(`${store}
function Pick(props: { onPick: (id: string) => void }) {
  return <div onClick={() => props.onPick('a')} />
}
const tree = <div><Pick onPick={(id) => toggle()} /></div>
`)
  assert.equal(untyped, null)
  const captured = inline(`${store}
declare const event: number
declare function use(value: number): void
function Capture(props: { onPick: () => void; on: boolean }) {
  return <div class={props.on ? 'a' : 'b'} onClick={(event: number) => props.onPick()} />
}
const tree = <div><Capture on={player.playing} onPick={() => use(event)} /></div>
`)
  assert.equal(captured, null)
})

test('a body that hands props anywhere whole keeps the invocation', () => {
  const out = inline(`${store}
declare function describe(value: object): string
function Whole(props: { label: string }) {
  return <div>{describe(props)}</div>
}
const tree = <div><Whole label={playLabel(player.position)} /></div>
`)
  assert.equal(out, null)
})
