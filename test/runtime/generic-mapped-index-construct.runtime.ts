//! expect: 1
interface Layout {
  [name: string]: string | { type: string }
}
type Named<L extends Layout> = Partial<Record<keyof L & string, Input>>
type Input = number | Value
class Value {
  value = 0
}
class Type<L extends Layout = Layout> {
  declare readonly layout: L
  readonly names: string[] = []
  constructor(layout: L) {
    this.names = Object.keys(layout)
  }
}
function fields<L extends Layout>(type: Type<L>, inputs: Input[] | Record<string, Input | undefined> | null): number {
  return inputs === null ? 0 : Array.isArray(inputs) ? inputs.length : type.names.length
}
class Struct<L extends Layout = Layout> extends Value {
  readonly type: Type<L>
  constructor(type: Type<L>, inputs: Input[] | Named<L> | null = null) {
    const count = fields(type, inputs)
    super()
    this.type = type
    this.value = count
  }
}
function make<const L extends Layout>(layout: L, params: Named<L>): Struct<L> {
  return new Struct(new Type(layout), params)
}
console.log(make({ time: 'float' }, { time: 3 }).value)
export {}
