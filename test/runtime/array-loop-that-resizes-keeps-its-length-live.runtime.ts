//! expect: pushed 4 turns 4 doubled 2 2 2 2
//! expect: truncated 2 turns 2
//! expect: appended 4
//! expect: mirrored 4 into 0 1 2 3
//! emitted-has: < (gea_arg_0->length())
// A loop over an Array that pushes onto it, assigns its length or stores past its
// end re-reads that length on every turn, whatever else it stores. A typed view's
// element store leaves every length alone, but a loop that also pushes onto the
// Array bounding it still sees each push.

function doubleThenGrow(xs: number[], limit: number): string {
  let turns = 0
  for (let i = 0; i < xs.length; i++) {
    xs[i] = (xs[i] ?? 0) * 2
    if (xs.length < limit) xs.push(1)
    turns++
  }
  return 'pushed ' + xs.length + ' turns ' + turns + ' doubled ' + xs.join(' ')
}

function truncate(xs: number[]): number {
  let turns = 0
  for (let i = 0; i < xs.length; i++) {
    xs[i] = 0
    if (i === 1) xs.length = 2
    turns++
  }
  return turns
}

function appendByStore(xs: number[], limit: number): number {
  for (let i = 0; i < xs.length; i++) if (xs.length < limit) xs[xs.length] = i
  return xs.length
}

function mirror(from: number[], into: Float64Array): number {
  for (let i = 0; i < from.length; i++) {
    into[i] = from[i] ?? 0
    if (from.length < into.length) from.push(i + 1)
  }
  return from.length
}

console.log(doubleThenGrow([1], 4))
const long = [5, 6, 7, 8]
const turns = truncate(long)
console.log('truncated', long.length, 'turns', turns)
console.log('appended', appendByStore([0], 4))
const into = new Float64Array(4)
console.log('mirrored', mirror([0], into), 'into', into[0], into[1], into[2], into[3])
