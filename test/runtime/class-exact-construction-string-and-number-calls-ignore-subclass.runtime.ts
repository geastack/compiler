// `String(x)` and `Number(x)` run the same ToPrimitive as `+` and templates,
// and a direct construction is no subclass instance: N's own `toString`, B's
// and D's `[Symbol.toPrimitive]` cannot answer for P, A or C.
class P {
  x = 1
}
class N extends P {
  toString(): string {
    return 'n'
  }
}
class A {
  toString(): string {
    return '5'
  }
}
class B extends A {
  [Symbol.toPrimitive](): number {
    return 9
  }
}
class C {
  valueOf(): number {
    return 3
  }
  toString(): string {
    return '4'
  }
}
class D extends C {
  [Symbol.toPrimitive](): number {
    return 9
  }
}
console.log(String(new P()), String(new A()), Number(new C()), String(new N()), new B() instanceof A, new D() instanceof C)
//! expect: [object Object] 5 3 n true true
