//! expect: saxpy 1 3 5 7 9
//! expect: sum 25
//! expect: short 2 4 6 7 9
//! expect: shifted 0 1 2 3 4
//! expect: narrowed 1 0 1 0 2 0
//! expect: empty 0
//! emitted-lacks: < (gea_arg_0->length())
//! emitted-lacks: < (gea_arg_1->length())
//! emitted-has: gea_dense_ok_
// A typed view's length cannot change in a loop that runs no program code: the
// runtime has no resizable buffer, and only program code can detach one.
// Re-reading `y.length` in the loop test on every turn kept saxpy from taking a
// window, so each store and load paid its bounds and detach checks. The element
// loads still run in order, because two views of one buffer see each other's
// stores in the same turn.

function saxpy(x: Float64Array, y: Float64Array, a: number): void {
  for (let i = 0; i < y.length; i++) y[i] = a * (x[i] ?? 0) + (y[i] ?? 0)
}

function sum(x: Float64Array): number {
  let total = 0
  for (let i = 0; i < x.length; i++) total += x[i] ?? 0
  return total
}

function shift(source: Float64Array, target: Float64Array): void {
  for (let i = 0; i < target.length; i++) target[i] = (source[i] ?? 0) + 1
}

function narrow(bytes: Uint8Array, words: Uint16Array): void {
  for (let i = 0; i < words.length; i++) words[i] = (bytes[i] ?? 0) + 1
}

const x = new Float64Array([0, 1, 2, 3, 4])
const y = new Float64Array(5).fill(1)
saxpy(x, y, 2)
console.log('saxpy', y[0], y[1], y[2], y[3], y[4])
console.log('sum', sum(y))
saxpy(new Float64Array([1, 1, 1]), y, 1)
console.log('short', y[0], y[1], y[2], y[3], y[4])

const buffer = new ArrayBuffer(5 * 8)
const whole = new Float64Array(buffer)
shift(new Float64Array(buffer, 0, 4), new Float64Array(buffer, 8, 4))
console.log('shifted', whole[0], whole[1], whole[2], whole[3], whole[4])

const shared = new ArrayBuffer(6)
const bytes = new Uint8Array(shared)
narrow(bytes, new Uint16Array(shared, 0, 3))
console.log('narrowed', bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5])

saxpy(new Float64Array(0), new Float64Array(0), 2)
console.log('empty', sum(new Float64Array(0)))
