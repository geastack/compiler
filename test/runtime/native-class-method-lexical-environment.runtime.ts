//! expect: action,cleanup
//! expect: 3 8 4 false

export {}

function scoped() {
  const log: string[] = []
  class Resource {
    action() {
      log.push('action')
    }
    close() {
      log.push('cleanup')
    }
  }
  function run() {
    const resource = new Resource()
    try {
      resource.action()
    } finally {
      resource.close()
    }
  }
  run()
  return log.join(',')
}
console.log(scoped())

// The lexical state stays with the original Function after extraction.
function counter(seed: number) {
  let total = seed
  class Counter {
    next(this: void) {
      return ++total
    }
  }
  return new Counter().next
}
const first = counter(2)
const second = counter(7)
console.log(first(), second(), first(), first === second)
