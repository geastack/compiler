//! expect: 6 true true 9 true hello test
//! expect: 9 false false 6 false hello t
//! expect: 6 true true
function searchPositions(offset?: number) {
  const text = 'hello test'
  console.log(
    text.indexOf('t', offset),
    text.includes('hello', offset),
    text.startsWith('hello', offset),
    text.lastIndexOf('t', offset),
    text.endsWith('test', offset),
    text.slice(0, offset)
  )
}
searchPositions()
searchPositions(7)
console.log('hello test'.indexOf('t', undefined), 'abc'.includes('b', undefined), 'abc'.startsWith('a', undefined))
