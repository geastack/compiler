//! expect: backed 1 true
//! expect: backed 2 false
//! expect: data 1 true
//! expect: data 2 false
//! expect: level 3 3 7
//! expect: level 4 9
//! expect: level 5 11
//! expect: plain level 12
//! expect: throws TypeError
//! expect: list on,on,plain

// One declared data member implemented three ways by three object literals of
// the same interface: a getter, another getter with a setter, and plain data.
// Shapes intern by type, so all three allocate one record; each object must
// still answer through its OWN implementation (ECMA-262 10.1.8.1 OrdinaryGet,
// 10.1.9.2 OrdinarySetWithOwnDescriptor).
interface Gauge {
  readonly enabled: boolean
  level: number
  name: string
}

let live = true
const backed: Gauge = {
  get enabled() {
    return live
  },
  get level() {
    return 3
  },
  name: 'on'
}

function settable(start: number): Gauge {
  let stored = start
  return {
    get enabled() {
      return stored > 0
    },
    get level() {
      return stored
    },
    set level(next: number) {
      stored = next + 2
    },
    name: 'on'
  }
}

const plain: Gauge = { enabled: true, level: 10, name: 'plain' }

console.log('backed 1', backed.enabled)
live = false
console.log('backed 2', backed.enabled)
console.log('data 1', plain.enabled)
const flipped: Gauge = { enabled: false, level: 0, name: 'off' }
console.log('data 2', flipped.enabled)

const gauge = settable(7)
console.log('level 3', backed.level, gauge.level)
gauge.level = 7
console.log('level 4', gauge.level)
gauge.level += 0
console.log('level 5', gauge.level)
plain.level = 12
console.log('plain level', plain.level)
try {
  backed.level = 5
  console.log('throws none')
} catch (error) {
  console.log('throws', error instanceof TypeError ? 'TypeError' : 'other')
}
const all: Gauge[] = [backed, gauge, plain]
console.log('list', all.map((entry) => entry.name).join(','))
