//! expect: x 1 false undefined null 1 2 [object Object]
class Point {
  x = 1
}
class Edge {
  size = 1
}
type Entry = string | number | boolean | object | Point[] | (Edge | undefined)[] | null | undefined
function describe(value: Entry): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number') return String(value)
  if (typeof value === 'boolean') return String(value)
  if (value === undefined) return 'undefined'
  if (value === null) return 'null'
  if (Array.isArray(value)) return String(value.length)
  return String(value)
}
function printEntries(entries: Entry[]) {
  let result = ''
  for (let i = 0; i < entries.length; i++) result += (i ? ' ' : '') + describe(entries[i])
  console.log(result)
}
const edges: (Edge | undefined)[] = [new Edge(), undefined]
printEntries(['x', 1, false, undefined, null, [new Point()], edges, {}])
