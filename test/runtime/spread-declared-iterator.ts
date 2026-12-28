//! expect: 1,2,3 4
//! expect: 2,4,8 3
//! emitted-has: gea::appendIteratorRange

// GetIterator captures next once. A step replacing that property cannot
// change the method used by subsequent steps of the same acquisition.
const cursor = {
  i: 0,
  [Symbol.iterator]() {
    return this
  },
  next() {
    this.next = () => ({ value: -1, done: true })
    return { value: ++this.i, done: this.i > 3 }
  }
}
console.log([...cursor].join(','), cursor.i)

const powers = {
  i: -1,
  [Symbol.iterator]() {
    return this
  },
  next() {
    ++this.i
    return { value: 2 ** (this.i + 1), done: this.i === 3 }
  }
}
function gatherPowers(...values: number[]) {
  return values.join(',')
}
console.log(gatherPowers(...powers), powers.i)
