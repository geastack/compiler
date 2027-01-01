//! expect: 1 2 3
//! expect: 7
//! expect: 7
//! expect: 1 2 3
class Matrix {
  i = 7
  clone() {
    return new Matrix()
  }
}
interface Data {
  axis?: Matrix
}
class Body {
  data: Data = {}
}
function transfer<T extends object, S extends T = T>(target: T, source: S | null): void {
  if (source === null) return
  const into = target as Record<string, unknown>
  const from = source as Record<string, unknown>
  for (const key in from) if (Object.hasOwn(from, key)) into[key] = from[key]
}
function read(body: Body) {
  const data: unknown = body.data.axis
  if (!Array.isArray(data) || data.length !== 3 || !data.every((x): x is number => typeof x === 'number')) throw Error('missing array')
  console.log(data[0], data[1], data[2])
}
function matrix(body: Body) {
  console.log((body.data.axis ?? new Matrix()).clone().i)
}
const a = new Body(),
  b = new Body()
b.data.axis = new Matrix()
const extra: Record<string, unknown> = JSON.parse('{"axis":[1,2,3]}')
transfer<object>(a.data, extra)
read(a)
matrix(b)
a.data.axis = b.data.axis
matrix(a)
transfer<object>(a.data, extra)
read(a)
