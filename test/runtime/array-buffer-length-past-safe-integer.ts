// new ArrayBuffer(2^64): ToIndex refuses a length past 2^53 - 1 with a
// RangeError. It must never reach the allocator, where the length would
// saturate to SIZE_MAX and the alignment lead would wrap it to a 14-byte block.
let n = 1
for (let k = 0; k < 64; k++) n *= 2
console.log('before')
const buffer = new ArrayBuffer(n)
new DataView(buffer).setUint8(4096, 7)
console.log(buffer.byteLength)
//! expect: before
//! expect-abort
