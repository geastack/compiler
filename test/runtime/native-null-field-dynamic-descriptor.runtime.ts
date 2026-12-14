//! expect: true true
//! expect: true false true
//! expect: false true
//! emitted-has: gea::applyNativeFieldDescriptor<std::nullptr_t

const original: { payload: null } = { payload: null }

function exercise(receiver: any, key: any): void {
  console.log(Reflect.set(receiver, key, null), receiver[key] === null)
  Object.defineProperty(receiver, key, { value: null, writable: false })
  const descriptor = Object.getOwnPropertyDescriptor(receiver, key)
  console.log(descriptor?.value === null, descriptor?.writable, descriptor?.enumerable)
  console.log(Reflect.set(receiver, key, null), receiver[key] === null)
}

exercise(original, JSON.parse('"payload"'))
