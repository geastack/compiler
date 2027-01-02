export {}
const prototypeKind = (value: any): string => {
  const prototype: any = Object.getPrototypeOf(value)
  return prototype === null ? 'null' : typeof prototype
}
const dynamic: any = Object.create(null)
dynamic.a = 1
const typed: Record<string, any> = Object.create(null)
typed.a = 1
const asAny: any = typed
const parsed: any = JSON.parse('{"a":1}')
console.log('dynamic ' + prototypeKind(dynamic) + ' ' + typeof dynamic.toString)
console.log('typed ' + prototypeKind(asAny) + ' ' + typeof asAny.toString)
console.log('ordinary ' + (Object.getPrototypeOf(parsed) === Object.prototype))
console.log([typed])
//! expect: dynamic null undefined
//! expect: typed null undefined
//! expect: ordinary true
//! expect: [ [Object: null prototype] { a: 1 } ]
