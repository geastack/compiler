//! expect: 1
//! expect: 2
class Material {
  x = 1
}
class Mesh {
  material: Material | (Material | undefined)[] = new Material()
}
const otherSkins = new WeakMap<Mesh, Material[]>()
function check(o: Mesh) {
  let n = 0
  for (const material of [o.material, otherSkins.get(o) ?? []].flat() as Material[]) n += material.x
  return n
}
const m = new Mesh()
console.log(check(m))
otherSkins.set(m, [new Material()])
console.log(check(m))
