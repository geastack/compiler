//! expect: min 2048
//! expect: max 1.5
//! expect: pair 2 2048
//! expect: framed 4 0 255 9
//! expect: rest 3 6.5
//! expect: mixed a 4096 2048
//! expect: empty 0

// Spreading a typed array drains `%TypedArray%.prototype.values` (ECMA-262
// 23.2.3.37): one Number per index, in order -- into a host rest parameter, a
// program rest parameter, and an array literal alike.
const dims = new Int32Array([4096, 2048])
console.log('min', Math.min(8000, ...dims))
const floats = new Float32Array([1.5, 0.25])
console.log('max', Math.max(...floats))
const pair = [...dims]
console.log('pair', pair.length, pair[1])
const bytes = new Uint8Array([0, 255])
const framed = [1, ...bytes, 9]
console.log('framed', framed.length, framed[1], framed[2], framed[3])
const sum = (...values: number[]): number => values.reduce((total, value) => total + value, 0)
console.log('rest', [...new Float64Array([1, 2, 3.5])].length, sum(...new Float64Array([1, 2, 3.5])))
const mixed: (string | number)[] = ['a', ...dims]
console.log('mixed', mixed[0], mixed[1], mixed[2])
console.log('empty', [...new Int16Array(0)].length)
export {}
