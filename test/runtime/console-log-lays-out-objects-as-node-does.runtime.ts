export {}
class Base {
  kind = 'base'
}
class User extends Base {
  id = 1
  name = 'ada'
  greet(): string {
    return this.name
  }
}
abstract class Shape {
  sides = 4
}
class Square extends Shape {
  private area = [1n, 2n]
  scale = (by: number): number => by
}
const rows: Record<string, unknown>[] = [{ id: 1, name: 'ada', blob: new Uint8Array([1, 2]), gone: null, big: 9007199254740993n }]
console.log(rows)
const base: Base = new User()
console.log(base, [base], { base })
const unknowns: unknown[] = [new User()]
console.log(unknowns)
console.log(new Square(), Square, [async () => 1])
const sym = Symbol('q')
console.log(sym, 5n, [5n], { sym })
console.log({ deep: { deeper: { deepest: { bottom: 1 } } }, list: [[[[1]]]] })
console.log(new Map<string, unknown>([['a', { b: 1 }]]), new Set(['x']))
console.log({
  quote: "it's",
  'needs-quotes': undefined,
  get computed(): number {
    return 1
  }
})
console.log(Array.from({ length: 120 }, (_, index) => index))
interface Link {
  next: Link | null
}
const link: Link = { next: null }
link.next = link
console.log(link)
//! expect: id: 1,
//! expect: name: 'ada',
//! expect: blob: Uint8Array(2) [ 1, 2 ],
//! expect: gone: null,
//! expect: big: 9007199254740993n
//! expect: User { kind: 'base', id: 1, name: 'ada' } [ User { kind: 'base', id: 1, name: 'ada' } ] { base: User { kind: 'base', id: 1, name: 'ada' } }
//! expect: [ User { kind: 'base', id: 1, name: 'ada' } ]
//! expect: Square { sides: 4, area: [ 1n, 2n ], scale: [Function: scale] } [class Square extends Shape] [ [AsyncFunction (anonymous)] ]
//! expect: Symbol(q) 5n [ 5n ] { sym: Symbol(q) }
//! expect: { deep: { deeper: { deepest: [Object] } }, list: [ [ [Array] ] ] }
//! expect: Map(1) { 'a' => { b: 1 } } Set(1) { 'x' }
//! expect: { quote: "it's", 'needs-quotes': undefined, computed: [Getter] }
//! expect: 0,  1,  2,  3,  4,  5,  6,  7,  8,  9, 10, 11,
//! expect: 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23,
//! expect: 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35,
//! expect: 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47,
//! expect: 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59,
//! expect: 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71,
//! expect: 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83,
//! expect: 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95,
//! expect: 96, 97, 98, 99,
//! expect: ... 20 more items
//! expect: <ref *1> { next: [Circular *1] }
