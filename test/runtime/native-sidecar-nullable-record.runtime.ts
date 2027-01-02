//! expect: false false
//! expect: true false
//! expect: true
//! expect: false true
class Base {
  id = 1
}
class Derived extends Base {
  town?: object | null
}
type View = Base & { town?: object | null }
function read(x: Base) {
  const y = x as View
  console.log(!!y.town, y.town === null)
}
const v = new Derived()
read(v)
const original: object = { zone: 'arm', side: -1 }
v.town = original
read(v)
function matches(x: Base) {
  return (x as View).town === original
}
console.log(matches(v))
v.town = null
read(v)
