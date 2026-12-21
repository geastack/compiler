//! expect: false true false
//! expect: 4 7 7
export {}

interface Archive {
  items: Pick<ReadonlyMap<string, unknown>, 'has'>
}

class Entry {
  value = 2
}
class Store {
  items = new Map<string, Entry>()
}
class Index {
  has(key: string) {
    return key === 'item'
  }
}
class Other {
  items = new Index()
}

function find<T extends Archive>(archive: T, key: string) {
  return archive.items.has(key)
}
const store = new Store()
const missing = find(store, 'item')
store.items.set('item', new Entry())
console.log(missing, find(store, 'item'), find(new Other(), 'missing'))

class Counter {
  value = 1
  run(n: number) {
    this.value += n
  }
}
function visit<T extends { counter: { value: number; run(n: number): void } }>(app: T) {
  const c = app.counter
  return () => {
    c.run(3)
    return c.value
  }
}
const counter = new Counter()
const tick = visit({ counter })
console.log(tick(), tick(), counter.value)

class App<R extends Pick<Counter, 'value'>> {
  counter: R
  constructor(value: R) {
    this.counter = value
  }
}
const second = visit(new App(counter))
//! expect: 10 10
console.log(second(), counter.value)
