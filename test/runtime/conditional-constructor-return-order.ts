//! expect: 3
//! expect: 1
//! expect: 15
//! expect: 2
//! emitted-lacks: gea::Value::box
//! emitted-lacks: gea::host::exactArm

function run(i: number) {
  class A {
    val = 3
    constructor(x: number) {
      this.val += x
    }
  }
  class B {
    val = 5
    constructor(x: number) {
      this.val += x * 10
    }
  }
  function choose(x: number) {
    return x > 0 ? B : A
  }
  const result = new (choose(i))(i++).val
  console.log(result)
  console.log(i)
}

run(0)
run(1)
