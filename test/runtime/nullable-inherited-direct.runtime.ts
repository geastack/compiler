export {}

class Parent {
  sum = 0
  add(child: Parent): void {
    this.sum += child.sum
  }
}
class Child extends Parent {
  constructor(value: number) {
    super()
    this.sum = value
  }
}
class Group extends Parent {
  attach(): void {
    this.add(new Counted(4))
  }
}
class Counted extends Child {
  constructor(value: number) {
    super(value)
    count++
  }
}

let count = 0
function argument(): Child {
  count++
  return new Child(3)
}
function invoke(holder: Child | undefined): void {
  holder!.add(argument())
}
const item = new Child(2)
invoke(item)
console.log(item.sum, count)
try {
  invoke(undefined)
} catch {
  console.log('missing', count)
}
const group = new Group()
group.attach()
console.log(group.sum, count)
function accept(first: Parent, second: Parent): void {
  console.log(first.sum, second.sum, count)
}
accept(new Counted(count), new Counted(count))
//! expect: 5 1
//! expect: missing 1
//! expect: 4 2
//! expect: 2 3 4
//! emitted-lacks: gea::nativeClassMethodValue<
