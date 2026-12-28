//! expect: {"success":true,"a":1,"b":2,"d":4}
//! expect: true false 4
//! expect: true 6
//! expect: error
//! expect: 6
//! expect: true
//! emitted-has: gea::nativeDynamicDelete(
//! emitted-lacks: ArrayObject<gea::Value>
export {}

function erase(array: number[], index: number) {
  return delete array[index]
}

function inspectArray() {
  const values = [1, 2, 3, 4]
  const alias = values
  const success = delete alias[2]
  console.log(JSON.stringify({ success, a: values[0], b: values[1], c: values[2], d: values[3] }))
  console.log(erase(values, 2), 2 in values, values.length)
  values[2] = 6
  console.log(2 in values, values[2])
  Object.defineProperty(values, 2, { configurable: false })
  try {
    delete values[2]
  } catch {
    console.log('error')
  }
  console.log(values[2])
  Object.freeze(values)
  console.log(delete values[9])
}
inspectArray()
