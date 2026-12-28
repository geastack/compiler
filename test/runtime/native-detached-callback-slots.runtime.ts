//! expect: arrow static plain
//! expect: true true
//! expect: generic generic generic
//! expect: assigned true
export {}

type Method = (this: any, text: string) => string
type Detached = (text: string) => string
let arrow: Method = (text) => text
class Callbacks {
  normal(text: string) {
    return text
  }
  static echo(this: any, text: string): string {
    return text
  }
  check(this: any, text: string): string {
    return this === undefined ? text : 'captured'
  }
}
function invoke(fn: Detached) {
  return fn('static')
}
const same: Detached = arrow
const callbacks = new Callbacks()
const detached: Detached = callbacks.check
console.log(same('arrow'), invoke(Callbacks.echo), detached('plain'))
console.log(same === arrow, detached === callbacks.check)
function generic<T extends Detached>(callback: T) {
  return callback('generic')
}
console.log(generic(arrow), generic(callbacks.normal), generic(callbacks.check))
let assigned: Detached
assigned = Callbacks.echo
console.log(assigned('assigned'), assigned === Callbacks.echo)
