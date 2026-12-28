//! expect: foobar
//! expect: 7,9
//! expect: 7:0,9:1
//! expect: 7:0,9:1
export {}

function run() {
  let result = ''
  function append(this: any, value: string) {
    result += this === undefined ? value : 'wrong receiver'
  }
  const strings = ['foo', 'bar']
  strings.forEach(append)
  console.log(result)
}
run()

const numbers = [7, 9]
function valueOnly(this: any, value: number) {
  return this === undefined ? value : -1
}
function valueAndIndex(this: any, value: number, index: number, array: number[]) {
  return this === undefined && array === numbers ? value + ':' + index : 'wrong receiver'
}
function ordinary(value: any, index: number) {
  return value + ':' + index
}
console.log(numbers.map(valueOnly).join(','))
console.log(numbers.map(valueAndIndex).join(','))
console.log(numbers.map(ordinary).join(','))
