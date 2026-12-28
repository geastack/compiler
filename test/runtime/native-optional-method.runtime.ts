//! expect: prefix-live

export {}

function readOptional() {
  const obj: { value: string; foo?(prefix: string): string; bar?(prefix: string): string } = {
    value: 'initial',
    foo(prefix: string) {
      return prefix + this.value
    }
  }
  obj.value = 'live'
  return obj.bar?.('unused') ?? obj.foo?.('prefix-')
}
console.log(readOptional())
