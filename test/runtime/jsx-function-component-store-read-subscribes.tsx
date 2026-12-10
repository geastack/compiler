//! compile-only
//! emitted-has: ::direct, gea_apply);
//! emitted-has: ::single, gea_apply);
//! emitted-has: ::mapped, gea_apply);
//! emitted-has: ::inlined, gea_apply);
//! emitted-has: ::best, gea_apply);
//! emitted-has: ::nested, gea_apply);
//! emitted-has: ::sure__rev, gea_apply);
//! emitted-has: ::bars__rev, gea_apply);
//! emitted-has: ::loose__rev, gea_apply);
//! emitted-has: ::local, gea_apply);
//! emitted-has: ::bare, gea_apply);
//! emitted-has: ::classLocal, gea_apply);
// A store field read while rendering is a dependency of what it renders, in
// every shape a render can take: written in the slot, inside a function
// component rendered alone or once per element of a `.map`, or read into a
// local `const` first. Each read names its own field, so each line above says
// which shape subscribed.
//
// The handwriting demo's probability bars (`function Bar({ index })` under
// `COLUMNS.map`) rendered once on the ESP32-P4 and never moved. Not because of
// the component or the map -- those already bound -- but for two reasons this
// fixture pins separately:
//
// - The render named its reads first (`const top = digits.best === index`,
//   `const h = digits.bars[index]`) and composed them in the slot
//   (`class={top ? ... : ...}`, `top: 46 - h`). Only a bare identifier was
//   substituted by its initializer, and never inside a style member, so a
//   composition of locals read "no field" and was rendered once. (`local`,
//   `bare`, `classLocal`.)
// - A style member whose value is optional -- an indexed read under
//   `noUncheckedIndexedAccess` -- was refused a thunk and written once, even
//   written in place. (`bars`, `loose`.)
import { Component, Store } from '@geastack/core'

class Meter extends Store {
  direct = 0
  single = 0
  mapped = 0
  inlined = 0
  bars: number[] = [1, 2, 3]
  best = -1
  nested = 0
  sure: number[] = [1, 2, 3]
  maybe: number | undefined = undefined
  loose: number | undefined = undefined
  local = -1
  bare = 0
  classLocal = 0
}
const meter = new Meter()
const COLUMNS = [0, 1, 2]

function Single() {
  return <view style={{ width: meter.single }} />
}

function Cell({ index }: { index: number }) {
  return <view style={{ width: meter.mapped + index }} />
}

// An element of a store array, indexed by the prop.
function BarCell({ index }: { index: number }) {
  return <view style={{ width: meter.bars[index] }} />
}

function SureCell({ index }: { index: number }) {
  return <view style={{ width: meter.sure[index]! }} />
}

function MaybeCell({ index }: { index: number }) {
  return <view style={{ width: meter.maybe ?? index }} />
}

function MaybeRaw() {
  return <view style={{ width: meter.maybe }} />
}

// The store read is taken into a local first and only the local is in the JSX, as the demo's `Bar` did.
function LocalCell({ index }: { index: number }) {
  const top = meter.local === index
  return <view class={top ? 'top' : 'plain'} />
}

// A class chosen by comparing a store field with the prop.
function TopCell({ index }: { index: number }) {
  return <view class={meter.best === index ? 'top' : 'plain'} />
}

function NestedCell({ index }: { index: number }) {
  return <view style={{ width: meter.nested + index }} />
}

// A function component that maps a function component, as the demo's view does.
function Row() {
  return (
    <view>
      {COLUMNS.map((index) => (
        <NestedCell index={index} />
      ))}
    </view>
  )
}

class Panel extends Component {
  template() {
    const bareWidth = meter.bare
    const wide = meter.classLocal > 3
    return (
      <view>
        <view style={{ width: meter.direct }} />
        <Single />
        {COLUMNS.map((index) => (
          <Cell index={index} />
        ))}
        {COLUMNS.map((index) => (
          <view style={{ width: meter.inlined + index }} />
        ))}
        {COLUMNS.map((index) => (
          <BarCell index={index} />
        ))}
        {COLUMNS.map((index) => (
          <TopCell index={index} />
        ))}
        <Row />
        {COLUMNS.map((index) => (
          <SureCell index={index} />
        ))}
        {COLUMNS.map((index) => (
          <MaybeCell index={index} />
        ))}
        {COLUMNS.map((index) => (
          <LocalCell index={index} />
        ))}
        <MaybeRaw />
        <view style={{ width: bareWidth }} />
        <view class={wide ? 'wide' : 'narrow'} />
        <view style={{ width: meter.loose }} />
      </view>
    )
  }
}
const tree = <Panel />
meter.direct = 1
meter.single = 2
meter.mapped = 3
meter.inlined = 4
meter.bars = [4, 5, 6]
meter.best = 1
meter.nested = 5
meter.sure = [7, 8, 9]
meter.maybe = 6
meter.loose = 7
meter.local = 2
meter.bare = 8
meter.classLocal = 9
void tree
