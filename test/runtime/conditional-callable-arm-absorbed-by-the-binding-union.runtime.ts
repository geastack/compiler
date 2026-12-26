type Encode = (value: string) => string
type FromFlag = (value: boolean) => string
interface Options {
  encode?: Encode | false
}
interface EncodeFirst {
  encode?: Encode | FromFlag | false
}
interface Counter {
  n: number
  run: Count | CountFlag | false
}
type Count = (this: Counter, value: string) => string
type CountFlag = (this: Counter, value: boolean) => string
const escapeAny = (value: string | number | boolean): string => `[${value}]`
const keep: Encode = (value) => value
const upper: Encode = (value) => value.toUpperCase()
const yes: FromFlag = (value) => (value ? 'yes' : 'no')
function pick(options: Options = {}): Encode {
  const encode = options.encode === undefined ? escapeAny : options.encode
  return encode || keep
}
function pickParenthesized(options: Options = {}): Encode {
  // prettier-ignore
  const encode = (options.encode === undefined ? escapeAny : options.encode)
  return encode || keep
}
function pickBehindAnObjectArm(options: Options = {}): string {
  const encode: object | Encode | false = options.encode === undefined ? escapeAny : options.encode
  return `${encode === escapeAny} ${typeof encode === 'function' ? encode('a b') : 'off'}`
}
function encodeFirst(options: EncodeFirst = {}): string {
  const encode = options.encode === undefined ? escapeAny : options.encode
  return encode === false ? 'off' : `${encode === escapeAny} ${encode === upper} ${encode === yes}`
}
function tagged(this: Counter, value: string | number | boolean): string {
  return `${this.n}:${value}`
}
function counted(run?: Count | CountFlag | false): Counter {
  const chosen = run === undefined ? tagged : run
  return { n: 7, run: chosen }
}
const counter = counted()
console.log(pick()('a b'), pick({ encode: false })('a b'), pick({ encode: upper })('a b'))
console.log(pickParenthesized()('a b'), pickParenthesized({ encode: false })('a b'), pickParenthesized({ encode: upper })('a b'))
console.log(pickBehindAnObjectArm(), pickBehindAnObjectArm({ encode: false }), pickBehindAnObjectArm({ encode: upper }))
console.log(encodeFirst(), encodeFirst({ encode: false }), encodeFirst({ encode: upper }), encodeFirst({ encode: yes }))
console.log(counter.run === tagged, counter.run !== false ? (counter.run as Count)('x') : 'off')
//! expect: [a b] a b A B
//! expect: [a b] a b A B
//! expect: true [a b] false off false A B
//! expect: true false false off false true false false false true
//! expect: true 7:x
export {}
