let cache = null
let evaluations = 0

function populate(ready, key) {
  ready && ((cache = new Map()), cache.set(key, new Map()), (cache = null))
}

populate(false, 'ignored')
populate(true, 'selected')
console.log(cache === null)
cache = new Map()
console.log((evaluations++, cache.set('value', new Map())) === cache, evaluations)
//! expect: true
//! expect: true 1
