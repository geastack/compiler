export {}
const count = new Array<number>(3)
const names = new Array<string>('item')
const numbers = new Array<number>(1, 2, 3)
const other = Array<string>('foo', 'bar')
console.log(count.length, 0 in count, names.length, names[0])
console.log(numbers.join(','), other.join(','))
//! expect: 3 false 1 item
//! expect: 1,2,3 foo,bar
