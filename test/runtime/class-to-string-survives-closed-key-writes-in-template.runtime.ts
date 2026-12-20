// Writes whose keys are all known never create an own `valueOf`, `toString`
// or well-known symbol member, so a template, `String(x)` and a string `+`
// still call each class's own `toString`: `Object.assign` from a typed props
// record, from a copy made with `Object.assign({}, ...)` and from another
// class instance, a write under a key typed as a union of literals, and a
// class holding a `Map` field.
interface Props {
  label: string
  count: number
}
class Widget {
  label = ''
  count = 0
  constructor(props: Props) {
    Object.assign(this, props)
  }
  toString(): string {
    return `${this.label}:${this.count}`
  }
}
class Point {
  x = 1
  y = 2
  toString(): string {
    return `(${this.x},${this.y})`
  }
}
class Settings {
  width = 0
  height = 0
  constructor(values: { width: number; height: number }) {
    const keys: ('width' | 'height')[] = ['width', 'height']
    for (const key of keys) this[key] = values[key]
  }
  set(key: 'width' | 'height', value: number): void {
    this[key] = value
  }
  toString(): string {
    return `${this.width}x${this.height}`
  }
}
class Registry {
  readonly entries = new Map<string, number>()
  add(key: string, value: number): this {
    this.entries.set(key, value)
    return this
  }
  toString(): string {
    return `Registry(${this.entries.size})`
  }
}
const w = new Widget({ label: 'w', count: 2 })
const p = new Point()
const copy = Object.assign({}, { x: p.x + 2, y: p.y })
const q = new Point()
Object.assign(q, copy)
const r = new Point()
Object.assign(r, q)
const s = new Settings({ width: 3, height: 4 })
s.set('width', 5)
const registry = new Registry().add('a', 1).add('b', 2)
console.log(`${w}`, String(w), `${p}`, String(q), 'r=' + r)
console.log(`${s}`, String(s), `${registry}`, 'n=' + registry)
//! expect: w:2 w:2 (1,2) (3,2) r=(3,2)
//! expect: 5x4 5x4 Registry(2) n=Registry(2)
