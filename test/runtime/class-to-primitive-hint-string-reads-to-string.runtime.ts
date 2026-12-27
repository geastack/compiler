// A template substitution and `String(x)` run ToPrimitive with hint "string"
// (ECMA-262 7.1.17), which tries `toString` before `valueOf`, so a class that
// declares `valueOf` still converts through its `toString` there; `Number(x)`
// runs that `valueOf`. A class with neither, or with only `[Symbol.iterator]`,
// is "[object Object]" under every hint. A static `valueOf` or `toString` lives
// on the constructor, not on the instance, so it changes nothing.
class Plain {
  x = 1
}
class Counted {
  valueOf(): number {
    return 3
  }
  toString(): string {
    return 'w'
  }
}
class OnlyValueOf {
  valueOf(): number {
    return 42
  }
}
class Steps {
  *[Symbol.iterator](): Generator<number> {
    yield 1
  }
}
class StaticOnly {
  static valueOf(): number {
    return 5
  }
  static toString(): string {
    return 's'
  }
}
const plain = new Plain()
const counted = new Counted()
const onlyValueOf = new OnlyValueOf()
const iterable = new Steps()
const staticOnly = new StaticOnly()
console.log(+plain, `${plain}`, 'p=' + plain)
console.log(`${counted}`, String(counted), Number(counted))
console.log(`${onlyValueOf}`, String(onlyValueOf), Number(onlyValueOf))
console.log(`${iterable}`, +iterable, 'q' + iterable)
console.log(`${staticOnly}`, +staticOnly, 'r' + staticOnly)
//! expect: NaN [object Object] p=[object Object]
//! expect: w w 3
//! expect: [object Object] [object Object] 42
//! expect: [object Object] NaN q[object Object]
//! expect: [object Object] NaN r[object Object]
