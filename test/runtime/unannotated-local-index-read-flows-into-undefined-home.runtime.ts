//! expect: unknown parameter missing undefined
//! expect: unknown parameter present present x
//! expect: any parameter missing undefined
//! expect: optional parameter missing undefined
//! expect: console.log missing undefined
//! expect: unknown slot missing true
//! expect: optional return missing true
//! expect: optional return present x
//! expect: symbol key unknown parameter missing undefined
//! expect: symbol key compared missing true
//! expect: symbol key unknown parameter present present y
//! expect: untyped let guard no node
//! expect: untyped let logged undefined
//! expect: untyped let unknown parameter missing undefined
//! expect: chained local unknown parameter missing undefined
//! expect: chained local unknown parameter present present x
//! expect: symbol union key local missing undefined
//! expect: symbol union key direct missing undefined
//! expect: symbol union key direct present present y
//! expect: after a branch missing undefined
//! expect: after a branch present present x
//! expect: after a loop missing undefined
//! expect: after an exclusion and a branch present x skip
// With `noUncheckedIndexedAccess` off the checker types a missing key's read
// as `string`. An unannotated local holding that read is widened to
// `string | undefined` only where a use observes the absence. A use whose
// destination has a home for `undefined` -- an `unknown`/`any` parameter,
// `console.log`, an `unknown` slot, an optional return -- is such a use, as it
// already is for the read itself: `consume(words[key])` and
// `const value = words[key]; consume(value)` must answer the same.
interface Words {
  [name: string]: string
}
const words: Words = { a: 'x' }
function consume(value: unknown): string {
  return value === undefined ? 'undefined' : 'present ' + String(value)
}
function consumeAny(value: any): string {
  return value === undefined ? 'undefined' : 'present ' + String(value)
}
function consumeOptional(value: string | undefined): string {
  return value === undefined ? 'undefined' : 'present ' + value
}
function lookup(key: string): string | undefined {
  const value = words[key]
  return value
}
const missing = words['b']
console.log('unknown parameter missing', consume(missing))
const present = words['a']
console.log('unknown parameter present', consume(present))
const missingAny = words['c']
console.log('any parameter missing', consumeAny(missingAny))
const missingOptional = words['d']
console.log('optional parameter missing', consumeOptional(missingOptional))
const logged = words['e']
console.log('console.log missing', logged)
const held = words['f']
const slot: unknown = held
console.log('unknown slot missing', slot === undefined)
console.log('optional return missing', lookup('g') === undefined)
console.log('optional return present', lookup('a'))
// A `[key: symbol]` signature is a dictionary too; the census finds it among
// the index infos, since `IndexKind` names only string and number.
interface Marks {
  [key: symbol]: string
}
const presentMark = Symbol('present')
const absentMark = Symbol('absent')
const marks: Marks = {}
marks[presentMark] = 'y'
const missingMark = marks[absentMark]
console.log('symbol key unknown parameter missing', consume(missingMark))
const comparedMark = marks[absentMark]
console.log('symbol key compared missing', comparedMark === undefined)
const presentByMark = marks[presentMark]
console.log('symbol key unknown parameter present', consume(presentByMark))
// Hono's RegExpRouter shape (#19): the `any` of an untyped local's assignment
// is no home for `undefined`; the read keeps its own carrier and the guard
// observes the absence.
let node
node = words['h']
console.log('untyped let guard', node ? 'node' : 'no node')
let assignedLogged
assignedLogged = words['i']
console.log('untyped let logged', assignedLogged)
let passed
passed = words['j']
console.log('untyped let unknown parameter missing', consume(passed))
const first = words['k']
const second = first
console.log('chained local unknown parameter missing', consume(second))
const firstPresent = words['a']
const secondPresent = firstPresent
console.log('chained local unknown parameter present', consume(secondPresent))
function pickMark(present: boolean): typeof presentMark | typeof absentMark {
  return present ? presentMark : absentMark
}
const absentPick = pickMark(false)
const pickedMark = marks[absentPick]
console.log('symbol union key local missing', consume(pickedMark))
console.log('symbol union key direct missing', consume(marks[absentPick]))
console.log('symbol union key direct present', consume(marks[pickMark(true)]))
function afterBranch(key: string, loud: boolean): string {
  const value = words[key]
  if (loud) console.log('loud')
  return consume(value)
}
function afterLoop(key: string, times: number): string {
  const value = words[key]
  for (let index = 0; index < times; index++) console.log('turn')
  return consume(value)
}
function afterExclusionAndBranch(key: string): string {
  const value = words[key]
  if (value === undefined) return 'skip'
  if (value === 'x') console.log('x')
  return consume(value)
}
console.log('after a branch missing', afterBranch('b', false))
console.log('after a branch present', afterBranch('a', true))
console.log('after a loop missing', afterLoop('b', 1))
console.log('after an exclusion and a branch', afterExclusionAndBranch('a'), afterExclusionAndBranch('b'))
