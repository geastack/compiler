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

import { fuseCanvasPixels } from './plugin.js'

const pixelLoop = `import type { CanvasRenderingContext2D as Context } from '@geastack/core'
function paint(ctx:Context){
  const img = ctx.createImageData(7, 5)
  const dst = img.data
  for(let n=0;n<35;n++){
    const red = n * 9
    dst[n*4]=red
    dst[n*4+1]=12
    dst[n*4+2]=20
    dst[n*4+3]=255
  }
  ctx.putImageData(img,0,0)
}`
const pixels = (text: string) => fuseCanvasPixels({ fileName: 'paint.ts', text })

test('opaque canvas writes use one native store only for a closed producer', () => {
  const output = pixels(pixelLoop)
  assert.ok(output && output.includes('__storeOpaque(img, n, red, 12, 20)'))
  assert.ok(output.includes('__createPackedImage(7, 5)'))
  assert.ok(!output.includes('img.data'))
  for (const escape of [
    'consume(img)',
    'consume(dst[0])',
    'consume({dst})',
    'consume(dst.buffer)',
    'const other = img.data',
    'consume({img})'
  ]) {
    assert.equal(pixels(pixelLoop.replace('ctx.putImageData', escape + '; ctx.putImageData')), null, escape)
  }
  for (const changed of [
    pixelLoop.replace('255', '128'),
    pixelLoop.replace('n*4+2', 'n*4+1'),
    pixelLoop.replace('n*4+1', 'n*4+1.5'),
    pixelLoop.replace('const red', 'n=0.25; const red'),
    pixelLoop.replace('@geastack/core', 'another-library')
  ])
    assert.equal(pixels(changed), null)
})

test('opaque canvas writes fuse when the file name is a Windows path', () => {
  const windows = fuseCanvasPixels({ fileName: 'C:\\app\\src\\paint.ts', text: pixelLoop })
  assert.equal(windows, pixels(pixelLoop))
})

test('immediate offscreen draw retains byte storage when the producer reads pixels', () => {
  const scaled = pixelLoop.replace(
    'ctx.putImageData(img,0,0)',
    `const buf=new OffscreenCanvas(img.width,img.height)
  buf.getContext('2d')!.putImageData(img,0,0)
  ctx.drawImage(buf,1,2,70,50)`
  )
  assert.ok(pixels(scaled)?.includes('__storeOpaque'))
  const read = pixels(scaled.replace('const buf', 'consume(dst[0]); const buf'))
  assert.ok(read?.includes('__drawPixels(img,1,2,70,50)'))
  assert.ok(read?.includes('img.data'))
  assert.equal(pixels(scaled.replace('ctx.drawImage', 'consume(buf); ctx.drawImage')), null)
})

test('byte-stride canvas loops preserve length and require four-byte alignment', () => {
  const loop = pixelLoop.replace('n<35;n++', 'n<dst.length;n+=4').replaceAll('n*4', 'n')
  const out = pixels(loop)
  assert.ok(out?.includes('__storeOpaque(img, (n / 4)'))
  assert.ok(out?.includes('img.width * img.height * 4'))
  assert.equal(pixels(loop.replace('n+=4', 'n+=2')), null)
})
