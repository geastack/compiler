function identity<T>(value: T): T {
  console.log('body', value)
  return value
}
const callback: (value: string) => void = identity
callback('kept')
console.log(identity<string>('direct'))
//! expect: body kept
//! expect: body direct
//! expect: direct
export {}
