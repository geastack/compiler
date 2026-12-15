//! expect: vec 2|list 1,2|empty 0|scalar 3|vecs 5|list a,b

// A user type predicate is an annotation, not a runtime fact. Its false
// branch narrows the checker's type, but a value of the predicated type can
// still reach it: `isNumberArray([])` is false, yet `[]` is a `number[]`.
// The native representation of the false branch must keep that arm, or the
// value has no alternative to land in. three's uniform cloning
// (`isUniformNumberArray`, `@return {value is number[]}`) returns empty
// arrays exactly this way.
class Vec {
  /** @param {number} x */
  constructor(x) {
    this.x = x
  }
  clone() {
    return new Vec(this.x + 1)
  }
}

/** @param {Vec | number[] | Vec[] | string[] | number} value @return {value is number[]} */
function isNumberArray(value) {
  return Array.isArray(value) && value.length > 0 && typeof value[0] === 'number'
}

/** @param {Vec | number[] | Vec[] | string[] | number} value @return {Vec | number[] | Vec[] | string[] | number} */
function cloneValue(value) {
  if (value instanceof Vec) return value.clone()
  if (isNumberArray(value)) return value.slice()
  if (Array.isArray(value) && value.length > 0) {
    const first = value[0]
    if (first instanceof Vec) {
      /** @type {Vec[]} */
      const cloned = []
      for (let i = 0; i < value.length; i++) {
        const item = value[i]
        if (item instanceof Vec) cloned.push(item.clone())
      }
      return cloned
    }
  }
  return value
}

/** @param {Vec | number[] | Vec[] | string[] | number} value */
function describe(value) {
  if (value instanceof Vec) return 'vec ' + value.x
  if (Array.isArray(value)) {
    if (value.length === 0) return 'empty 0'
    const head = value[0]
    return head instanceof Vec ? 'vecs ' + head.x : 'list ' + value.join(',')
  }
  return 'scalar ' + value
}

/** @type {number[]} */
const empty = []
/** @type {Array<Vec | number[] | Vec[] | string[] | number>} */
const values = [new Vec(1), [1, 2], empty, 3, [new Vec(4)], ['a', 'b']]
console.log(values.map((value) => describe(cloneValue(value))).join('|'))
