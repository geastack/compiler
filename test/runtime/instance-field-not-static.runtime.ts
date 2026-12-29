export {}
class Base {
  static tag = 'base'
  field = 'instance'
}
class Derived extends Base {}
console.log((Base as any).field, (Derived as any).field, Derived.tag, new Derived().field)
//! expect: undefined undefined base instance
