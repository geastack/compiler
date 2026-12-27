// A cell whose only write is `new A()` holds an A and never a B, wherever it
// is read: B's `valueOf` and N's own `toString` cannot answer its ToPrimitive.
class A {
  toString(): string {
    return '5'
  }
}
class B extends A {
  valueOf(): number {
    return 7
  }
}
class P {
  x = 1
}
class N extends P {
  toString(): string {
    return 'n'
  }
}
const a = new A()
const p = new P()
const later = (): string => `${+a}|${p}`
console.log(+a, 'x' + a, `${a}`, `${p}`, later(), new B().valueOf(), String(new N()))
//! expect: 5 x5 5 [object Object] 5|[object Object] 7 n
