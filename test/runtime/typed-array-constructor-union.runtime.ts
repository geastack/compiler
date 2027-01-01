//! expect: 3 4464
//! expect: 3 70000
function allocate(short: boolean) {
  const ArrayKind = short ? Uint16Array : Uint32Array
  const value = new ArrayKind(3)
  value[0] = 70000
  console.log(value.length, value[0])
}
allocate(true)
allocate(false)
