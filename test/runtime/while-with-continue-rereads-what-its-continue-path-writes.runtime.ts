//! expect: 5 1004 1204 3005

// Each back edge of a `while` with `continue` belongs to one loop. A write on
// the `continue` path alone still changes what the next turn's test reads, so
// neither the string, the array length nor the field may be read once ahead of
// the loop.
function countAcross(first: string, second: string): number {
  let text = first
  let count = 0
  let at = 0
  while (at < text.length) {
    if (text.charCodeAt(at) !== 10) {
      at += 1
      if (at === text.length && text !== second) {
        text = second
        at = 0
      }
      continue
    }
    count += 1
    at += 1
  }
  return count
}

function drain(items: number[]): number {
  let total = 0
  let at = 0
  while (at < items.length) {
    const item = items[at]!
    at += 1
    if (item > 1) {
      items.push(item >> 1)
      continue
    }
    total += item
  }
  return at * 100 + total
}

class Counter {
  count = 0
}

function stepUntil(counter: Counter, limit: number): number {
  let turns = 0
  while (counter.count < limit && turns < 50) {
    turns += 1
    if (turns % 3 === 0) {
      counter.count += 1
      continue
    }
  }
  return turns * 100 + counter.count
}

function countAcrossFromInside(first: string, second: string): number {
  let text = first
  let count = 0
  let at = 0
  outer: while (at < text.length) {
    let turn = 0
    while (turn < 2) {
      turn += 1
      if (text.charCodeAt(at) === 65 && text !== second) {
        text = second
        at = 0
        continue outer
      }
    }
    if (text.charCodeAt(at) === 10) count += 1
    at += 1
  }
  return count * 1000 + text.length
}

console.log(countAcross('a\nb', '\n\n\nxyz\n'), drain([8, 4, 3, 1]), stepUntil(new Counter(), 4), countAcrossFromInside('xA\n', '\n\n\nzz'))
