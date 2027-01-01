//! emitted-has: ->elementForNumber(
//! expect: AB¡
//! expect: 0 0
//! expect: false false false false 0
//! expect: true true false false 0
export {}

// A UTF-8 reader inspects the leading byte before checking that the sequence
// is complete. Its last read is always absent for a complete message.
function decode(bytes: Uint8Array) {
  for (let text = '', i = 0; ;) {
    let c = bytes[i++]!
    const extra = (c > 127 ? 1 : 0) + (c > 223 ? 1 : 0) + (c > 239 ? 1 : 0)
    if (i + extra > bytes.length) return text
    if (!extra) text += String.fromCharCode(c)
    else {
      c = ((c & 31) << 6) | (bytes[i++]! & 63)
      text += String.fromCharCode(c)
    }
  }
}
console.log(decode(new Uint8Array([65, 66, 194, 161])))
console.log(decode(new Uint8Array(0)).length, decode(new Uint8Array([194])).length)

function compare(bytes: Uint8Array, key: number) {
  const c = bytes[key]!
  console.log(c < 1, c <= 0, c > 1, c >= 1, c | 0)
}
const zeros = new Uint8Array(1)
compare(zeros, 1)
compare(zeros, 0)
