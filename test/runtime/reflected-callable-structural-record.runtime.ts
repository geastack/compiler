//! expect: float
//! expect: vec3
//! expect: vec4
//! expect: true
// A caller can install a narrower metadata record than the declared
// interface. The reflected result must observe subsequent replacements.
interface Layout {
  type: string
}
class Value {
  x = 1
}
interface Handle {
  (...values: (Value | number)[]): Value
  readonly isFn: true
  readonly shaderNode: { layout: Layout | null }
  setLayout(layout: Layout): Handle
}
function make(layout: Layout | null): Handle {
  const invoke = (...args: (Value | number)[]): Value => {
    const first = args[0]
    return first instanceof Value ? first : new Value()
  }
  const shaderNode: { layout: Layout | null } = { layout: null }
  const members = {
    isFn: true as const,
    shaderNode,
    setLayout(value: Layout) {
      shaderNode.layout = value
      return fn
    }
  }
  const fn = Object.assign(invoke, members)
  if (layout !== null) members.setLayout(layout)
  return fn
}
function read(fn: Handle): Layout | null {
  return Reflect.get(fn, 'shaderNode').layout
}
function select(handles: readonly Handle[]): string {
  for (const fn of handles) {
    const layout = read(fn)
    if (layout !== null) return layout.type
  }
  return ''
}
const shader = make({ type: 'float' })
const supplied = {
  isFn: true as const,
  shaderNode: { layout: { type: 'vec3' } },
  setLayout(_layout: Layout): Handle {
    return shader
  }
}
const external = Object.assign((..._args: (Value | number)[]) => new Value(), supplied)
console.log(select([shader]))
console.log(select([external]))
function metadata(fn: Handle): Handle['shaderNode'] {
  return Reflect.get(fn, 'shaderNode')
}
const held = metadata(external)
supplied.shaderNode.layout = { type: 'vec4' }
console.log(held.layout?.type)
const input = new Value()
console.log(shader(input) === input)
export {}
