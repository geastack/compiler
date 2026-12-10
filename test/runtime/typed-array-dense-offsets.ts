// Reads of one typed array at several loop-invariant offsets, the pooled
// epilogue of a convolution: every window is bounded at the preheader, none
// per access.
declare const i32Brand: unique symbol
type i32 = number & { readonly [i32Brand]?: never }

class Requantization {
  readonly m: Int32Array
  readonly c: Int32Array
  readonly s: Int32Array
  constructor(n: number) {
    this.m = new Int32Array(n)
    this.c = new Int32Array(n)
    this.s = new Int32Array(n)
    for (let o = 0; o < n; o++) {
      this.m[o] = 3 + o
      this.c[o] = 5 * o
      this.s[o] = 2 + (o & 3)
    }
  }
}

function pooled(acc: Int32Array, n: i32, rq: Requantization, out: Int8Array, at: i32): void {
  const mq = rq.m
  const cq = rq.c
  const sq = rq.s
  for (let o: i32 = 0; o < n; o++) {
    let a: i32 = acc[o]!
    const r: i32 = acc[n + o]!
    const d: i32 = acc[2 * n + o]!
    const e: i32 = acc[3 * n + o]!
    if (r > a) a = r
    if (d > a) a = d
    if (e > a) a = e
    const q: i32 = (Math.imul(a, mq[o]!) + cq[o]!) >> sq[o]!
    const z: i32 = q & ~(q >> 31)
    out[at + o] = z > 127 ? 127 : z
  }
}

function digest(out: Int8Array): string {
  let text = ''
  for (let i = 0; i < out.length; i++) text += (i === 0 ? '' : ',') + out[i]
  return text
}

const acc = new Int32Array(64)
for (let i = 0; i < 64; i++) acc[i] = ((i * 37) % 101) - 40
const m = new Requantization(16)
const out = new Int8Array(20)
pooled(acc, 16, m, out, 2)
console.log(digest(out))
pooled(acc, 8, m, out, 0)
console.log(digest(out))
//! expect: 0,0,35,28,11,11,17,47,31,6,127,79,25,23,127,82,68,7,0,0
//! expect: 40,0,11,11,17,47,35,6,31,6,127,79,25,23,127,82,68,7,0,0
//! emitted-lacks: gea_dense_extent_0
