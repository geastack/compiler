//! expect: 3 true
class Base {
  x = 2
}
class Mesh extends Base {
  y = 3
}
class Group extends Base {
  z = 4
}
function figure(mesh: Mesh) {
  const body = new Group()
  return {
    body,
    parts: [mesh].map((x) => x),
    follow() {
      body.x = mesh.y
    }
  }
}
const table = new Map<number, { body: Base; parts: readonly Base[]; follow(): void }>()
const mesh = new Mesh()
table.set(0, figure(mesh))
const handle = table.get(0)!
handle.follow()
console.log(handle.body.x, handle.parts[0] === mesh)
