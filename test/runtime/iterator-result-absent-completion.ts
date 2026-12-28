//! expect: abc
//! expect: 0a1b2c

// The final call evaluates items[i] once past the end. Its undefined
// belongs to the completion, never to the loop's string yield carrier.
function values() {
  const items = ['a', 'b', 'c']
  function iterate(): IterableIterator<string> {
    let i = 0
    return {
      [Symbol.iterator]() {
        return this
      },
      next() {
        return { value: items[i], done: i++ >= items.length }
      }
    }
  }
  let answer = ''
  for (const item of iterate()) answer += item
  return answer
}
function pairs() {
  const items = ['a', 'b', 'c']
  function iterate(): IterableIterator<[string, string]> {
    let i = 0
    return {
      [Symbol.iterator]() {
        return this
      },
      next() {
        return { value: [i.toString(), items[i]], done: i++ >= items.length }
      }
    }
  }
  let answer = ''
  for (const [index, item] of iterate()) answer += index + item
  return answer
}
console.log(values())
console.log(pairs())
