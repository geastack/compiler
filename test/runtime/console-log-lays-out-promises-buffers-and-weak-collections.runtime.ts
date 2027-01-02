//! expect: Holder {
//! expect:   weak: WeakMap { <items unknown> },
//! expect:   bytes: ArrayBuffer { [Uint8Contents]: <00 00 00 00>, [byteLength]: 4 },
//! expect:   n: 1
//! expect: }
//! expect: { rejected: Promise { <rejected> 5 } }
//! expect: [ WeakSet { <items unknown> }, WeakMap { <items unknown> } ]
//! expect: {
//! expect:   big: ArrayBuffer {
//! expect:     [Uint8Contents]: <00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00>,
//! expect:     [byteLength]: 60
//! expect:   }
//! expect: }
//! expect: { pending: Promise { <pending> }, nothing: Promise { undefined } }
//! expect: [ Promise { { a: 1, b: [Array] } } ]

class Holder {
  weak = new WeakMap<object, number>()
  bytes = new ArrayBuffer(4)
  n = 1
}
console.log(new Holder())
const rejected = Promise.reject(5)
rejected.catch(() => {})
console.log({ rejected })
console.log([new WeakSet<object>(), new WeakMap<object, number>()])
console.log({ big: new ArrayBuffer(60) })
console.log({ pending: new Promise<number>(() => {}), nothing: Promise.resolve() })
console.log([Promise.resolve({ a: 1, b: [1, 2] })])
