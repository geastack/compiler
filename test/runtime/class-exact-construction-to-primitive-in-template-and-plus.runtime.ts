// The same exact-receiver evidence under the other ToPrimitive readers: a `+`
// operand (hint "default", answered as "number") and a template
// substitution (hint "string"). A fresh `new Base()` cannot be the subclass
// whose `valueOf` or own `toString` would run instead of the base's prototype
// `toString`.
class Amount {
  toString(): string {
    return '5'
  }
}
class Counted extends Amount {
  valueOf(): number {
    return 7
  }
}
class Plain {
  x = 1
}
class Named extends Plain {
  toString(): string {
    return 'named'
  }
}
console.log('n=' + new Amount(), 1 + +new Amount(), `${new Amount()}`, new Counted().valueOf())
console.log(`${new Plain()}`, 'p=' + new Plain(), `${new Named()}`)
//! expect: n=5 6 5 7
//! expect: [object Object] p=[object Object] named
