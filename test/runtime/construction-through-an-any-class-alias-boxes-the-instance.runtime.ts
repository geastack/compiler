//! expect: 3
//! expect: 2 1
class Point {
  x: number
  constructor(x: number) {
    this.x = x
  }
}
class Counted {
  count: number
  constructor(...values: any[]) {
    this.count = values.length
  }
}
const alias: any = Point
const made = new alias(3)
console.log(made.x)
const countedAlias: any = Counted
const pair: any = new countedAlias(3, 4)
const build = (make: () => any): any => make()
console.log(pair.count, build(() => new countedAlias(1)).count)
