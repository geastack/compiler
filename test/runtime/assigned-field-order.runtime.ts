export {}
class Base {
  constructor(public n: number) {}
}
class Child extends Base {
  total = this.a + this.b + this.n
  constructor(
    public a = 2,
    public b = 5
  ) {
    super(3)
    this.a = 99
  }
}
const instance = new Child()
console.log(instance.total, instance.a)
//! expect: 10 99
