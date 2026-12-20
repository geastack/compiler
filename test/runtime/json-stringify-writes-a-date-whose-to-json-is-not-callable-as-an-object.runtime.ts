// SerializeJSONProperty (ECMA-262 25.5.2.2) calls toJSON only when it is
// callable. A Date whose own toJSON is a number or an object is serialized
// as an ordinary object with that own key, and only a Date that keeps the
// intrinsic method writes its ISO string. Expected lines are node's output.
const numbered: any = new Date(0)
numbered.toJSON = 0
const boxed: any = new Date(0)
boxed.toJSON = { inner: 1 }
const plain: any = new Date(0)
console.log('member', JSON.stringify({ date: numbered }))
console.log('element', JSON.stringify([boxed]))
console.log('intrinsic', JSON.stringify({ date: plain }))
//! expect: member {"date":{"toJSON":0}}
//! expect: element [{"toJSON":{"inner":1}}]
//! expect: intrinsic {"date":"1970-01-01T00:00:00.000Z"}
