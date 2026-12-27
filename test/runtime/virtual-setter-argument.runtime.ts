//! expect: 112 115 117
// A virtual entry takes the base parameter, even when the setter on the
// static receiver accepts a wider value. Only its adapter widens the input.
class Source {
  result = 0
  get value(): number {
    return this.result
  }
  set value(input: number) {
    this.result = input
  }
}
class Extended extends Source {
  constructor() {
    super()
    this.value = 2
  }
  override get value(): number {
    return this.result
  }
  override set value(input: number | string) {
    super.value = typeof input === 'number' ? input + 10 : input.length
  }
}
class Last extends Extended {
  override get value(): number {
    return this.result
  }
  override set value(input: number | string) {
    super.value = input
    this.result += typeof input === 'number' ? 100 : 200
  }
}
function write(item: Extended, input: number): void {
  item.value = input
}
const item = new Last()
const initial = item.result
write(item, 5)
const updated = item.result
item.value = 7
console.log(initial, updated, item.result)
