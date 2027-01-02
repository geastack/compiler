//! expect: null:s
//! expect: true true
//! expect: null,1
//! expect: null null
//! expect: null!

const describe = (a: string | null, b: string | null): string => (a === null ? 'null' : a) + ':' + b
const boxed: any = describe
console.log(boxed(null, 's'))

const pick = (present: boolean): string | null => (present ? 's' : null)
const boxedPick: any = pick
console.log(boxedPick(false) === null, boxedPick(true) === 's')

const rest = (...values: (number | null)[]): string => values.map((value) => String(value)).join()
const boxedRest: any = rest
console.log(boxedRest(null, 1))

const seen: any[] = []
const keep = (...callbacks: any[]): any => callbacks[0]
const listener: any = keep((a: string | null, b: number | null) => {
  seen.push(a, b)
})
listener(null, null)
console.log(seen[0], seen[1])

class Reader {
  suffix = '!'
  read(value: string | null): string {
    return String(value) + this.suffix
  }
}
const reader: any = new Reader()
console.log(reader.read(null))
