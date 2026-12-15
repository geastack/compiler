//! expect: value 7

class Ctx {
  constructor() {
    this.seed = 6
  }
}

function Make(ctx) {
  const cache = {}
  function look(key) {
    if (cache[key] !== undefined) return cache[key]
    const found = ctx.seed + key.length
    cache[key] = found
    return found
  }
  return {
    has: function (key) {
      return look(key) !== 0
    },
    get: function (key) {
      return look(key)
    }
  }
}

class Holder {
  constructor() {
    const ctx = new Ctx()
    let box
    function fill() {
      box = Make(ctx)
    }
    fill()
    this.box = box
  }
}
const holder = new Holder()
console.log('value', holder.box.get('a'), holder.box.has('b'))
