// @ts-nocheck
//! expect: present=64,4,16,16,2,3,false
//! expect: absent=NaN,NaN,NaN,NaN,NaN,NaN,false
//! expect: clone=NaN,NaN,NaN,NaN,NaN,NaN,false
//! expect: local=NaN,NaN,NaN,NaN,NaN,0,NaN,NaN|2,4,5,16,4,12,5,1
//! expect: edges=0,NaN,NaN,-1,NaN|2,9.486832980505138,1,3,NaN
//! expect: forward=undefined
//! emitted-lacks: presentOrThrow
// Every Math function runs ToNumber on its arguments (ECMA-262 21.3.2), so an
// absent optional Number reaches it as NaN, exactly as it reaches `x * 4`. A
// constructor whose JSDoc parameters are optional and a `clone()` that
// constructs `new this.constructor()` with no arguments left the fields
// absent; the product read NaN while `Math.sqrt` of the same field went
// through a presence load and threw "Cannot use an absent value where the
// program requires one". Covers fields and parameters, direct and `const`
// aliased Math reads, rest-frame Math.max/min/hypot, an absent `null` (ToNumber
// is 0), a guarded read, and a program function's Number formal, which is not
// a ToNumber position and keeps receiving `undefined`.

export {}

class Batch {
  /** @param {number} [maxCount] @param {number} [scale] */
  constructor(maxCount, scale) {
    this._maxCount = maxCount
    this._scale = scale
  }
  sizes() {
    const product = this._maxCount * 4
    const root = Math.sqrt(this._maxCount)
    const big = Math.max(this._maxCount, 2)
    const floor = Math.floor(this._maxCount)
    const ceil = Math.ceil(this._scale)
    const hyp = Math.hypot(this._scale * 2)
    const less = this._maxCount < 3
    return [product, root, big, floor, ceil, hyp, less].join(',')
  }
  clone() {
    return new this.constructor()
  }
}

/** @param {number} [n] */
function local(n) {
  const root = Math.sqrt
  return [Math.sqrt(n), Math.abs(n), n + 1, Math.pow(n, 2), Math.round(n), Math.imul(n, 3), root(n + 21), Math.min(n, 1)].join(',')
}

/** @param {number} [n] @param {number} [m] */
function edges(n, m) {
  const nul = m === undefined ? null : m
  const guarded = n === undefined ? -1 : Math.sqrt(n)
  return [Math.sqrt(nul), Math.hypot(n, 3), Math.min(n, 1), guarded, Math.sqrt(undefined)].join(',')
}

/** @param {number} v */
function takesNumber(v) {
  return typeof v
}

/** @param {number} [n] */
function forward(n) {
  return takesNumber(n)
}

console.log('present=' + new Batch(16, 1.5).sizes())
console.log('absent=' + new Batch().sizes())
console.log('clone=' + new Batch(9, 2).clone().sizes())
console.log('local=' + local() + '|' + local(4))
console.log('edges=' + edges() + '|' + edges(9, 4))
console.log('forward=' + forward())
