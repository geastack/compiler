//! expect: false
//! expect: true
//! expect: false true
class Item {
  ready = false
}
class Stage {
  declare prepare: (item: Item) => void
  setup() {
    this.prepare = (item) => {
      item.ready = true
    }
  }
  add(item: Item) {
    this.prepare?.(item)
  }
}
const stage = new Stage()
const item = new Item()
stage.add(item)
console.log(item.ready)
stage.setup()
stage.add(item)
console.log(item.ready)

// Field order forces a read of the bare callable before its initializer.
function markReady(target: Item) {
  target.ready = true
}
class OrderedStage {
  target = new Item()
  before = this.add(this.target)
  prepare = markReady
  add(target: Item) {
    this.prepare?.(target)
    return target.ready
  }
}
const ordered = new OrderedStage()
console.log(ordered.before, ordered.add(ordered.target))
