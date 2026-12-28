export {}

// A plain string search passes the matched string, UTF-16 position, and
// original subject. Every invocation gets a distinct array of actuals.
const calls: any[][] = []
function record(...args: any[]): string {
  calls.push(args)
  return '$&'
}
console.log('😀xéx'.replace('x', record))
console.log('😀xéx'.replaceAll('x', record))
console.log('miss'.replaceAll('x', record))
console.log(JSON.stringify(calls))
console.log(calls[0] !== calls[1], calls[1] !== calls[2])

function afterMatch(match: string, ...args: any[]): string {
  return match + JSON.stringify(args)
}
function afterPosition(match: string, position: number, ...args: any[]): string {
  return match + position + JSON.stringify(args)
}
console.log('aba'.replace('b', afterMatch))
console.log('aba'.replaceAll('a', afterPosition))
console.log('aza'.replaceAll('a', (match, pos, input) => match + pos + input))

const positions: number[] = []
function empty(_match: string, index: number): string {
  positions.push(index)
  return ''
}
console.log('é😀'.replaceAll('', empty), positions.join(','))

//! expect: 😀$&éx
//! expect: 😀$&é$&
//! expect: miss
//! expect: [["x",2,"😀xéx"],["x",2,"😀xéx"],["x",4,"😀xéx"]]
//! expect: true true
//! expect: ab[1,"aba"]a
//! expect: a0["aba"]ba2["aba"]
//! expect: a0azaza2aza
//! expect: é😀 0,1,2,3

// An empty asserted field acquires only the rest arguments pushed into it.
// Their actual types survive the return through the surrounding record.
function collect() {
  const result = { values: [] as string[], text: '' }
  function save(...args: any[]): string {
    result.values.push(...args)
    return '#'
  }
  result.text = 'aba'.replaceAll('a', save)
  return result
}
console.log(JSON.stringify(collect()))
//! expect: {"values":["a",0,"aba","a",2,"aba"],"text":"#b#"}
