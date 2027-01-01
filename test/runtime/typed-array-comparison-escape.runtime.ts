//! emitted-lacks: ->elementForNumber(
//! expect: 4 5
export {}

function escapeByte(bytes: Uint8Array, key: number) {
  const c = bytes[key]!
  if (c < 8) return c
  return 0
}

function captureByte(bytes: Uint8Array, key: number) {
  const c = bytes[key]!
  const read = () => c
  return c > 0 ? read() : 0
}

const bytes = new Uint8Array([4, 5])
console.log(escapeByte(bytes, 0), captureByte(bytes, 1))
