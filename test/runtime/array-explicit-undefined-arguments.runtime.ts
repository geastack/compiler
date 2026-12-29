//! expect: 1,2
//! expect: x,y
//! expect: 0 1,8,2,3
//! expect: 1,8,9,2,3
//! expect: 9,2,3 1,8
//! emitted-lacks: ArrayObject<gea::Value>
//! emitted-lacks: gea::Value::box(gea::Value::Tag::Null
export {}

console.log([1, '2'].join(undefined))
console.log(['x', 'y'].join(undefined))
const values = [1, 2, 3]
const removed = values.splice(1, undefined as any, 8)
console.log(removed.length, values.join(undefined))
values.splice(2, null as any, 9)
console.log(values.join())
console.log(values.splice(2).join(), values.join())
