// The same integer read as `guarded-member-call-integer-result`, with the member
// rewritten to a callable that answers a fraction. The rewrite is one more body
// the call can run, so the read stays a double and 1.5 reaches the cursor.
//! expect: before 4
//! expect: after 3.5
//! emitted-lacks: gea::requireIntegralCallResult(

interface Codec {
  readLength(bytes: Uint8Array, at: number): number
}

const Codec: Codec = {
  readLength(bytes: Uint8Array, at: number): number {
    return bytes[at]! | (bytes[at + 1]! << 8)
  }
}

function walk(bytes: Uint8Array): number {
  let index = 0
  while (index + 2 <= bytes.length) index += 2 + Codec.readLength(bytes, index)
  return index
}

console.log(`before ${walk(new Uint8Array([2, 0, 7, 7]))}`)
Codec.readLength = (_bytes: Uint8Array, _at: number): number => 1.5
console.log(`after ${walk(new Uint8Array([2, 0, 7, 7]))}`)
