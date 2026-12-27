//! dynamic-fallback
//! expect: {"a":"get:a:true","b":["trap:apply:0:2:1"]}
// SerializeJSONProperty (ECMA-262 25.5.2.2) reads toJSON with the object as
// receiver and calls it with the key. A proxy's get trap may answer the read,
// and a proxy over a function runs its apply trap with the receiver and the
// key as the one argument.
const target = { n: 1 }
const viaGet: any = new Proxy(target, {
  get(object, key) {
    if (key === 'toJSON')
      return function (this: any, name: string) {
        return 'get:' + name + ':' + (this === viaGet)
      }
    return (object as any)[key]
  }
})
const method = function (this: any, name: string) {
  return 'apply:' + name + ':' + this.n
}
const trapped = new Proxy(method, {
  apply(callee, receiver, args) {
    return 'trap:' + callee.apply(receiver, args as [string]) + ':' + args.length
  }
})
const holder: any = { n: 2, toJSON: trapped }
console.log(JSON.stringify({ a: viaGet, b: [holder] }))
