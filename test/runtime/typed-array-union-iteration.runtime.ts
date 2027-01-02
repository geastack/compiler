//! expect: 2,8,1,7
//! expect: 70001,70000
function copy(a: Uint16Array | Uint32Array) {
  const dst: number[] = []
  for (const n of a) {
    dst.push(n + 1)
    if (n === 1) a[1] = 7
  }
  dst.push(...a)
  console.log(dst.join(','))
}
copy(new Uint16Array([1, 2]))
copy(new Uint32Array([70000]))
