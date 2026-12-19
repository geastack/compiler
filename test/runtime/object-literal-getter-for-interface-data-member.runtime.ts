//! expect: active true
//! expect: mode on
//! expect: active false
//! expect: mode off
//! expect: label on/8
//! expect: wrapped 5
//! expect: gpu active true
//! expect: gpu mode gpu

// An object literal may implement an interface's plain data member with an
// accessor: `readonly active: boolean` is satisfied by `get active() { ... }`,
// and every read runs the getter (ECMA-262 10.1.8.1 OrdinaryGet). A game's
// temporal-state record does exactly this to answer from live state, beside
// plain data and generic methods, and hands the record out of a factory --
// and a second backend builds the same interface with its own getters.
interface TemporalState {
  readonly active: boolean
  readonly mode: string
  settleFrames: number
  hud<A extends unknown[], R>(composite: (...args: A) => R): (...args: A) => R
  label(): string
}

function temporal(enabled: boolean): TemporalState {
  let mode = enabled ? 'on' : 'off'
  const state: TemporalState = {
    get active() {
      return mode !== 'off'
    },
    get mode() {
      return mode
    },
    settleFrames: enabled ? 8 : 0,
    hud(composite) {
      return (...args) => composite(...args)
    },
    label() {
      return `${mode}/${state.settleFrames}`
    }
  }
  setMode = (next: string): void => {
    mode = next
  }
  return state
}

let setMode = (next: string): void => void next
const state = temporal(true)
console.log('active', state.active)
console.log('mode', state.mode)
const label = state.label()
setMode('off')
console.log('active', state.active)
console.log('mode', state.mode)
console.log('label', label)
console.log('wrapped', state.hud((a: number, b: number) => a + b)(2, 3))

function gpuTemporal(): TemporalState {
  const frames = 4
  return {
    get active() {
      return frames > 0
    },
    get mode() {
      return 'gpu'
    },
    settleFrames: frames,
    hud(composite) {
      return composite
    },
    label() {
      return 'gpu'
    }
  }
}
const gpu = gpuTemporal()
console.log('gpu active', gpu.active)
console.log('gpu mode', gpu.mode)
