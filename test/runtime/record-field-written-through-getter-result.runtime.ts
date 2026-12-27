//! expect: direct=Y
//! expect: selected=0|1|1000 0|0|2500
//! expect: toggled=0|0|1000 0|1|2500
// A record held in a class field and written only through a getter's result
// (`this.cur.sweepOn = v`, `get cur() { return this.w1 }`) is written: a
// later read of the field must see the store. The receiver walk stopped at
// the getter read -- the getter's own `this` never joined the construction's
// walk, and the getter's result was matched against read markers as if they
// were the accesses -- so no store through the getter reached the record, and
// `g.sweepOn ? 1 : 0` was decided from the field's initializer `false`.

export {}

interface Gen {
  on: boolean
  sweepOn: boolean
  hz: number
}

class Single {
  w1: Gen = { on: false, sweepOn: false, hz: 1000 }
  get cur(): Gen {
    return this.w1
  }
}

class Pair {
  active: 1 | 2 = 1
  w1: Gen = { on: false, sweepOn: false, hz: 1000 }
  w2: Gen = { on: false, sweepOn: false, hz: 2500 }
  get cur(): Gen {
    return this.active === 1 ? this.w1 : this.w2
  }
  get sweeping(): boolean {
    return this.cur.sweepOn
  }
  set sweeping(v: boolean) {
    this.cur.sweepOn = v
  }
}

function key(g: Gen): string {
  return `${g.on ? 1 : 0}|${g.sweepOn ? 1 : 0}|${g.hz}`
}

const single = new Single()
single.cur.sweepOn = true
console.log(`direct=${single.w1.sweepOn ? 'Y' : 'N'}`)

const pair = new Pair()
pair.sweeping = !pair.sweeping
console.log(`selected=${key(pair.w1)} ${key(pair.w2)}`)
pair.sweeping = false
pair.active = 2
pair.sweeping = true
console.log(`toggled=${key(pair.w1)} ${key(pair.w2)}`)
