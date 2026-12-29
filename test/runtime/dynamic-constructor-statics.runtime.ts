export {}

class Component {
  static active = true
}
class Child extends Component {}
class Other {
  static active = false
}

function describe(candidate: any) {
  return typeof candidate === 'function' && candidate.active ? candidate.name : 'inactive'
}

console.log(
  describe(Child),
  describe(Other),
  describe(() => 0)
)
Component.active = false
Other.active = true
console.log(describe(Child), describe(Other))

//! expect: Child inactive inactive
//! expect: inactive Other
