// An inherited method that has no native template must not read the
// expando table and convert its absent entry into a callable.
const values = Math.random() < 0.5 ? new Float32Array([1.5]) : new Uint16Array([1])
console.log(values.at(0))
//! expect-refusal: a "get" of "at"
export {}
