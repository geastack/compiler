//! expect: 36
//! expect: 280
//! expect: 0 19 0 2.5
//! expect: 9
// The callee sees the original allocation even after an alias changes the
// length or contents, and a typed view keeps its byte offset and store rules.
function sample(values: ArrayLike<number>, edit: () => void): number {
  const first = values[0]!
  edit()
  return first + values.length * 10 + values[0]!
}

interface NumericIndex {
  [index: number]: number
}

const advance = (values: NumericIndex): number => {
  values[0] = values[0]! + 1
  return values[0]!
}

function relay(data: Uint8Array | Float32Array): number {
  return advance(data)
}

function readBoth(source: Uint8Array, alternative: number[]): number {
  let data: ArrayLike<number> = source
  let total = 0
  for (let i = 0; i < 2; i++) {
    total += data.length + data[0]!
    data = alternative
  }
  return total
}

const numbers = [2, 3]
const bytes = new Uint8Array([19, 5, 6])
const view = bytes.subarray(1)
console.log(
  sample(numbers, () => {
    numbers[0] = 4
    numbers.push(5)
  })
)
console.log(
  sample(view, () => {
    bytes[1] = 255
  })
)
console.log(relay(view), bytes[0], bytes[1], relay(new Float32Array([1.5])))
console.log(readBoth(view, numbers))
export {}
