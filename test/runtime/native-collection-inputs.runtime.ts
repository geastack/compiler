//! expect: 4 true true true true
//! expect: 3 true true true false
//! expect: last other
//! expect: true
export {}

class Material {
  id: number
  constructor(id: number) {
    this.id = id
  }
}
const a = new Material(1)
const b = new Material(2)
type Choices = Material | (Material | undefined)[]
function flatten(rows: Choices[]) {
  return rows.flat()
}
const sparse: (Material | undefined)[] = []
sparse[1] = a
sparse[2] = undefined
sparse[3] = b
const rows: Choices[] = []
rows[1] = b
rows[2] = sparse
const flat = flatten(rows)
console.log(flat.length, flat[0] === b, flat[1] === a, 2 in flat && flat[2] === undefined, flat[3] === b)

const values = new Float64Array([7, 2, NaN, 2, -0, 0, 9])
const unique = new Set(values.subarray(1, 6))
console.log(unique.size, unique.has(2), unique.has(NaN), unique.has(0), unique.has(9))

const cache = new WeakMap([a, b, a].map((key, i) => [key, i === 0 ? 'first' : i === 1 ? 'other' : 'last']))
console.log(cache.get(a), cache.get(b))
const entries: [Material, string][] = []
entries[1] = [a, 'after hole']
try {
  new WeakMap(entries)
  console.log(false)
} catch (error) {
  console.log(error instanceof TypeError)
}
