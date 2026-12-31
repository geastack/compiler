//! expect: any parameter seen
//! expect: any result 7
//! expect: whole instance 5
//! expect: literal none
//! emitted-has: if (!gea_present_label) return false; gea_out =
//! emitted-has: if (!gea_present_id) return false; gea_out =
//! emitted-has: if (!gea_present_base) return false; gea_out =

// Here values really cross into `any` through the interface: an argument, a
// result, and the instance itself. A name chosen at run time then reads them,
// so their fields must stay readable by name.
class Argument {
  label: string
  constructor(label: string) {
    this.label = label
  }
}
class Answer {
  id: number
  constructor(id: number) {
    this.id = id
  }
}
interface Open {
  look(value: Argument, key: string): string
  make(id: number): any
  count(): number
}
class Opened {
  base = 5
  look(value: any, key: string): string {
    return String(value[key])
  }
  make(id: number): Answer {
    return new Answer(id)
  }
  count(): number {
    return this.base
  }
}
class Slot {
  open: Open
  constructor(open: Open) {
    this.open = open
  }
}
const keys = ['label', 'id', 'base']
const slot = new Slot(new Opened())
console.log('any parameter', slot.open.look(new Argument('seen'), keys[0]!))
console.log('any result', slot.open.make(7)[keys[1]!])
const whole: any = slot.open
console.log('whole instance', whole[keys[2]!])
slot.open = { look: () => 'none', make: () => null, count: () => keys.length }
console.log('literal', slot.open.look(new Argument('unseen'), keys[0]!))
