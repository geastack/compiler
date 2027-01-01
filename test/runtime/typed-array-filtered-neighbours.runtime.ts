//! expect: 0,7
//! expect: 7,0
export {}
function neighbours(was: Float64Array, k: number, wide: number) {
  const n = [k % wide ? was[k - 1] : NaN, k % wide < wide - 1 ? was[k + 1] : NaN, was[k - wide], was[k + wide]].filter(
    (x): x is number => x !== undefined && !Number.isNaN(x)
  )
  return n.join(',')
}
const cells = new Float64Array([NaN, 0, 7, NaN])
console.log(neighbours(cells, 0, 2))
console.log(neighbours(cells, 3, 2))
