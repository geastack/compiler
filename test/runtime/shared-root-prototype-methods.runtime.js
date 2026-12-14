'use strict'

/** @param {{value: number}} state */
function Root(state) {
  this.state = state
}

HydrationRoot.prototype.render = Root.prototype.render = /** @param {number} value */ function (value) {
  this.state.value = value
}

HydrationRoot.prototype.unmount = Root.prototype.unmount = function () {
  this.state.value = 0
}

/** @param {{value: number}} state */
function HydrationRoot(state) {
  this.state = state
}

const state = { value: 0 }
const root = new Root(state)
const hydrated = new HydrationRoot(state)
console.log(Root.prototype.render === HydrationRoot.prototype.render)
console.log(root.render === hydrated.render)
root.render(7)
console.log(state.value)
hydrated.unmount()
console.log(state.value)

//! expect: true
//! expect: true
//! expect: 7
//! expect: 0
